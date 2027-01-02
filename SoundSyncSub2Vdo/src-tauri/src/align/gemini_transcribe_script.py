import json, mimetypes, os, re, shutil, sys, tempfile, time
from google import genai

WORKER_RESULT_PREFIX = "__GEMINI_WORKER_RESULT__"
HTTP_TIMEOUT_MS = 300000

_client_cache = {"api_key": None, "client": None}
_ctc_cache = {
    "dir": None,
    "tok": None,
    "model": None,
    "device": None,
    "dtype": None,
    "uroman": None,
    "torch": None,
    "F": None,
    "np": None,
    "wave": None,
}


def parse_offset(s):
    if not s:
        return 0.0
    return float(str(s).rstrip("s"))


def get_genai_client(api_key):
    if _client_cache["client"] is not None and _client_cache["api_key"] == api_key:
        return _client_cache["client"]
    client = genai.Client(
        api_key=api_key,
        http_options={
            "api_version": "v1beta",
            "timeout": HTTP_TIMEOUT_MS,
            "client_args": {"http2": False},
        },
    )
    _client_cache["api_key"] = api_key
    _client_cache["client"] = client
    return client


def load_cached_chunk(cache_dir, ci, expected_offset):
    if not cache_dir:
        return None
    cache_path = os.path.join(cache_dir, f"chunk_{ci:03d}.json")
    if not os.path.isfile(cache_path):
        return None
    try:
        with open(cache_path, "r", encoding="utf-8") as cf:
            data = json.load(cf)
        if not isinstance(data, dict):
            return None
        if abs(float(data.get("offset", -999.0)) - expected_offset) > 0.05:
            return None
        cached_words = data.get("words")
        fallback_text = data.get("fallback_text", "")
        if not isinstance(cached_words, list) or not isinstance(fallback_text, str):
            return None
        return cached_words, fallback_text
    except Exception:
        return None


def save_cached_chunk(cache_dir, ci, chunk_offset, chunk_words_list, fallback_text):
    if not cache_dir:
        return
    try:
        os.makedirs(cache_dir, exist_ok=True)
        cache_path = os.path.join(cache_dir, f"chunk_{ci:03d}.json")
        tmp_path = cache_path + ".tmp"
        payload = {
            "offset": chunk_offset,
            "words": chunk_words_list,
            "fallback_text": fallback_text or "",
        }
        with open(tmp_path, "w", encoding="utf-8") as cf:
            json.dump(payload, cf, ensure_ascii=True)
        os.replace(tmp_path, cache_path)
    except Exception:
        pass


def get_ctc_bundle(local_ctc):
    if _ctc_cache["model"] is not None and _ctc_cache["dir"] == local_ctc:
        return _ctc_cache

    import wave, numpy as np, torch, torchaudio.functional as F, uroman
    from transformers import AutoModelForCTC, AutoTokenizer

    device = "cuda" if torch.cuda.is_available() else "cpu"
    if device == "cuda":
        try:
            _x = torch.zeros(1, 1, 16, device="cuda")
            _w = torch.zeros(1, 1, 3, device="cuda")
            _ = torch.nn.functional.conv1d(_x, _w)
            del _x, _w
        except Exception:
            device = "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    tok = AutoTokenizer.from_pretrained(local_ctc, local_files_only=True)
    ctc_model = (
        AutoModelForCTC.from_pretrained(local_ctc, local_files_only=True, dtype=dtype)
        .to(device)
        .eval()
    )
    _ctc_cache.update({
        "dir": local_ctc,
        "tok": tok,
        "model": ctc_model,
        "device": device,
        "dtype": dtype,
        "uroman": uroman.Uroman(),
        "torch": torch,
        "F": F,
        "np": np,
        "wave": wave,
    })
    return _ctc_cache


def run_ctc_alignment(words, ctc_wav_path, lang_code):
    local_ctc = os.path.expanduser("~/.cache/huggingface/mms-300m-1130-forced-aligner")
    if not (words and ctc_wav_path and os.path.isfile(ctc_wav_path) and os.path.isdir(local_ctc)):
        return
    try:
        sys.stderr.write("กำลังซิงค์เวลาคำพูดกับเสียงจริงด้วย CTC Aligner…\n")
        sys.stderr.flush()
        bundle = get_ctc_bundle(local_ctc)
        torch = bundle["torch"]
        F = bundle["F"]
        np = bundle["np"]
        wave = bundle["wave"]
        device = bundle["device"]
        dtype = bundle["dtype"]
        tok = bundle["tok"]
        ctc_model = bundle["model"]
        ur = bundle["uroman"]

        with wave.open(ctc_wav_path, "rb") as wf:
            frames = wf.readframes(wf.getnframes())
            audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0

        chunk_samples = 30 * 16000
        probs_list = []
        frame_times = []
        with torch.inference_mode():
            for s in range(0, len(audio), chunk_samples):
                ch_a = audio[s:s + chunk_samples]
                if len(ch_a) < 400:
                    continue
                inp = torch.from_numpy(ch_a).unsqueeze(0).to(device, dtype=dtype)
                logits = ctc_model(inp).logits
                lp_chunk = torch.log_softmax(logits.float(), dim=-1).cpu()
                probs_list.append(lp_chunk)
                ch_start = float(s) / 16000.0
                ch_dur = float(len(ch_a)) / 16000.0
                n_f = lp_chunk.shape[1]
                frame_times.extend([ch_start + (fi + 0.5) * (ch_dur / n_f) for fi in range(n_f)])

        if probs_list and frame_times:
            log_probs = torch.cat(probs_list, dim=1)
            ctc_vocab = tok.get_vocab()
            lcode = "tha" if lang_code.lower().startswith("th") else lang_code.lower()
            digit_map = {
                "0": "ศูนย์", "1": "หนึ่ง", "2": "สอง", "3": "สาม", "4": "สี่",
                "5": "ห้า", "6": "หก", "7": "เจ็ด", "8": "แปด", "9": "เก้า",
                "๐": "ศูนย์", "๑": "หนึ่ง", "๒": "สอง", "๓": "สาม", "๔": "สี่",
                "๕": "ห้า", "๖": "หก", "๗": "เจ็ด", "๘": "แปด", "๙": "เก้า",
            }
            # Align in short windows guided by API timestamps so F.forced_align
            # never builds a multi-billion-cell DP trellis on long recordings.
            windows = []
            cur_win = []
            win_target_sec = 60.0
            win_max_sec = 120.0
            for w in words:
                if not cur_win:
                    cur_win = [w]
                    continue
                prev = cur_win[-1]
                win_dur = float(w["end"]) - float(cur_win[0]["start"])
                gap = float(w["start"]) - float(prev["end"])
                chunk_changed = w.get("chunk", 0) != prev.get("chunk", 0)
                if chunk_changed or win_dur >= win_max_sec or (win_dur >= win_target_sec and gap >= 0.25):
                    windows.append(cur_win)
                    cur_win = [w]
                else:
                    cur_win.append(w)
            if cur_win:
                windows.append(cur_win)

            import bisect
            prev_en = 0.0
            total_frames = log_probs.shape[1]
            max_fi = len(frame_times) - 1
            for win_words in windows:
                try:
                    w_start_t = max(0.0, float(win_words[0]["start"]) - 0.5)
                    w_end_t = float(win_words[-1]["end"]) + 0.5
                    f0 = max(0, bisect.bisect_left(frame_times, w_start_t))
                    f1 = min(total_frames, bisect.bisect_right(frame_times, w_end_t))
                    if f1 <= f0:
                        continue

                    targets = []
                    w_spans = []
                    for w in win_words:
                        wt = w["word"]
                        if lcode == "tha":
                            wt = re.sub(r"[0-9๐-๙]", lambda m: digit_map.get(m.group(0), m.group(0)), wt)
                        rom = ur.romanize_string(wt, lcode=lcode)
                        ids = [ctc_vocab[c] for c in rom if c in ctc_vocab and c != " "]
                        s_idx = len(targets)
                        targets.extend(ids)
                        w_spans.append((s_idx, len(targets)))

                    n_win_frames = f1 - f0
                    if not targets or n_win_frames < len(targets):
                        continue

                    lp_win = log_probs[:, f0:f1, :]
                    t_tensor = torch.tensor([targets], dtype=torch.int32)
                    aligned_tokens, scores = F.forced_align(lp_win, t_tensor, blank=0)
                    token_spans = F.merge_tokens(aligned_tokens[0], scores[0])
                    win_prev_en = prev_en
                    for w, (s_idx, e_idx) in zip(win_words, w_spans):
                        if e_idx > s_idx and e_idx <= len(token_spans) and max_fi >= 0:
                            f_st = min(max_fi, max(0, f0 + int(token_spans[s_idx].start)))
                            f_en = min(max_fi, max(0, f0 + int(token_spans[e_idx - 1].end) - 1))
                            st = max(win_prev_en, frame_times[f_st])
                            en = max(st + 0.04, frame_times[f_en] + 0.02)
                            w["start"] = round(st, 3)
                            w["end"] = round(en, 3)
                            win_prev_en = en
                        else:
                            w["start"] = round(win_prev_en, 3)
                            w["end"] = round(win_prev_en + 0.05, 3)
                            win_prev_en += 0.05
                    prev_en = win_prev_en
                except Exception as win_err:
                    sys.stderr.write(f"CTC window skipped ({win_err}), keeping API timestamps\n")
                    sys.stderr.flush()
                    prev_en = max(prev_en, float(win_words[-1]["end"]))
        if device == "cuda":
            try:
                torch.cuda.empty_cache()
            except Exception:
                pass
    except Exception as ctc_err:
        sys.stderr.write(f"CTC alignment skipped ({ctc_err}), using API timestamps\n")
        sys.stderr.flush()


def run_job(job):
    chunks = job["chunks"]
    api_key = job["api_key"]
    lang = job.get("language", "")
    silences = job.get("silences", [])
    ctc_wav_path = job.get("ctc_wav_path", "")
    chunk_cache_dir = job.get("chunk_cache_dir", "")
    vocab = [v.strip() for v in job.get("vocabulary", []) if isinstance(v, str) and v.strip()][:1000]
    lang_code = "th-TH" if lang.strip().lower() in ("", "th", "th-th") else lang.strip()

    client = get_genai_client(api_key)
    words = []
    fallback_texts = []
    total_chunks = len(chunks)

    for ci, ch in enumerate(chunks):
        chunk_path = ch["path"]
        chunk_offset = float(ch.get("offset", 0.0))
        label = f" (ท่อน {ci + 1}/{total_chunks})" if total_chunks > 1 else ""

        cached = load_cached_chunk(chunk_cache_dir, ci, chunk_offset)
        if cached is not None:
            cached_words, cached_fallback = cached
            sys.stderr.write(f"ใช้ผลถอดเสียงจากแคช{label}…\n")
            sys.stderr.flush()
            words.extend(cached_words)
            if cached_fallback:
                fallback_texts.append((chunk_offset, cached_fallback))
            continue

        uploaded = None
        temp_ascii_path = None
        try:
            upload_path = chunk_path
            if not os.path.basename(chunk_path).isascii():
                ext = os.path.splitext(chunk_path)[1] or ".mp3"
                fd, temp_ascii_path = tempfile.mkstemp(prefix=f"gup_{ci}_", suffix=ext)
                os.close(fd)
                shutil.copy2(chunk_path, temp_ascii_path)
                upload_path = temp_ascii_path
            mime = mimetypes.guess_type(upload_path)[0] or "audio/mpeg"
            last_err = None
            response = None
            for attempt in range(1, 6):
                try:
                    if uploaded is None:
                        sys.stderr.write(f"กำลังอัปโหลดไฟล์เสียงไปยัง Google Files API{label} (ครั้งที่ {attempt})…\n")
                        sys.stderr.flush()
                        uploaded = client.files.upload(file=upload_path, config={"mime_type": mime})

                    cfg = {
                        "language_codes": [lang_code],
                        "mode": {
                            "type": "verbatim",
                            "diarization_mode": "speaker",
                            "timestamp_granularities": ["word"],
                        },
                    }
                    if vocab:
                        cfg["custom_vocabulary"] = vocab

                    sys.stderr.write(f"กำลังถอดเสียงด้วย gemini-transcribe-1{label}…\n")
                    sys.stderr.flush()
                    response = client.interactions.create(
                        model="gemini-transcribe-1",
                        input=[{
                            "type": "audio",
                            "uri": uploaded.uri,
                            "mime_type": uploaded.mime_type,
                        }],
                        generation_config={"transcription_config": cfg},
                    )
                    break
                except Exception as req_err:
                    last_err = req_err
                    if isinstance(req_err, UnicodeEncodeError):
                        raise last_err
                    err_s = str(req_err)
                    is_server_busy = any(code in err_s for code in ("503", "429", "500", "502", "504", "service_unavailable"))
                    is_file_bad = any(code in err_s for code in ("404", "NOT_FOUND", "FAILED_PRECONDITION", "400"))
                    if is_file_bad and uploaded is not None:
                        try:
                            client.files.delete(name=uploaded.name)
                        except Exception:
                            pass
                        uploaded = None
                    if attempt < 5:
                        wait_s = (15 * attempt) if is_server_busy else (5 * attempt)
                        sys.stderr.write(f"เซิร์ฟเวอร์ Google กำลังหนาแน่น/สะดุด รอ {wait_s} วินาทีแล้วลองใหม่ ({attempt}/5)…\n")
                        sys.stderr.flush()
                        time.sleep(wait_s)
                    else:
                        raise last_err

            chunk_words_list = []
            for step in getattr(response, "steps", []) or []:
                for content in getattr(step, "content", []) or []:
                    for ann in getattr(content, "annotations", []) or []:
                        if getattr(ann, "type", None) == "word_info":
                            wt = (getattr(ann, "text", "") or "").strip()
                            if wt:
                                spk = str(getattr(ann, "speaker", "") or "").strip()
                                chunk_words_list.append({
                                    "word": wt,
                                    "start": parse_offset(getattr(ann, "start_offset", "0s")) + chunk_offset,
                                    "end": parse_offset(getattr(ann, "end_offset", "0s")) + chunk_offset,
                                    "speaker": spk,
                                    "chunk": ci,
                                })
            chunk_fallback = ""
            if not chunk_words_list:
                ft = (getattr(response, "output_text", "") or "").strip()
                if ft:
                    chunk_fallback = ft
                    fallback_texts.append((chunk_offset, ft))
            words.extend(chunk_words_list)
            if chunk_words_list or chunk_fallback:
                save_cached_chunk(chunk_cache_dir, ci, chunk_offset, chunk_words_list, chunk_fallback)
        finally:
            if uploaded:
                try:
                    client.files.delete(name=uploaded.name)
                except Exception:
                    pass
            if temp_ascii_path and os.path.exists(temp_ascii_path):
                try:
                    os.remove(temp_ascii_path)
                except Exception:
                    pass

    run_ctc_alignment(words, ctc_wav_path, lang_code)

    # Keep only the dominant (main) speaker per chunk so listener backchannels ("ครับ", "เจ้าค่ะ", etc.) are omitted.
    if words:
        spk_chars = {}
        for w in words:
            spk = w.get("speaker", "")
            if spk:
                ci_k = w.get("chunk", 0)
                spk_chars.setdefault(ci_k, {})
                spk_chars[ci_k][spk] = spk_chars[ci_k].get(spk, 0) + len(w["word"])
        main_spk = {
            ci_k: max(counts.items(), key=lambda kv: kv[1])[0]
            for ci_k, counts in spk_chars.items()
            if counts
        }
        words = [
            w for w in words
            if not w.get("speaker")
            or w.get("chunk", 0) not in main_spk
            or w["speaker"] == main_spk[w.get("chunk", 0)]
        ]

    segments = []
    if words:
        max_chars = 60
        max_gap = 0.45
        used_silences = set()

        def has_audio_pause(prev_end, next_start):
            lo = prev_end - 0.12
            hi = next_start + 0.12
            for idx, (s0, s1) in enumerate(silences):
                if idx in used_silences:
                    continue
                if s0 <= hi and s1 >= lo:
                    used_silences.add(idx)
                    return True
            return False

        groups = []
        cur = []
        cur_len = 0
        for w in words:
            if not cur:
                cur = [w]
                cur_len = len(w["word"])
                continue
            gap = w["start"] - cur[-1]["end"]
            wt = w["word"]
            # Never split before Thai repetition/abbreviation marks or tiny syllable fragments unless there is a real pause
            is_attached_frag = wt.startswith("ๆ") or wt.startswith("ฯ")
            audio_pause = has_audio_pause(cur[-1]["end"], w["start"])
            if not is_attached_frag and (
                (audio_pause and cur_len >= 10)
                or (gap > max_gap and cur_len >= 10)
                or (cur_len >= 28 and gap >= 0.20)
                or ((cur_len + len(wt)) > max_chars and (gap >= 0.05 or len(wt) >= 3 or audio_pause))
            ):
                groups.append(cur)
                cur = [w]
                cur_len = len(w["word"])
            else:
                cur.append(w)
                cur_len += len(w["word"])
        if cur:
            groups.append(cur)

        # Merge very short trailing/isolated fragments (<= 8 chars, e.g. "อดทน") into the previous cue if close.
        merged_groups = []
        for g in groups:
            g_txt = "".join(item["word"] for item in g).strip()
            if (
                merged_groups
                and len(g_txt) <= 8
                and (float(g[0]["start"]) - float(merged_groups[-1][-1]["end"])) <= 0.50
            ):
                prev_txt = "".join(item["word"] for item in merged_groups[-1]).strip()
                if len(prev_txt) + len(g_txt) <= max_chars:
                    merged_groups[-1].extend(g)
                    continue
            merged_groups.append(g)

        for g in merged_groups:
            st = float(g[0]["start"])
            en = max(st + 0.1, float(g[-1]["end"]))
            txt = "".join(item["word"] for item in g).strip()
            if txt:
                segments.append({"text": txt, "start": round(st, 3), "end": round(en, 3)})
    elif fallback_texts:
        for off, txt in fallback_texts:
            segments.append({"text": txt, "start": round(off, 3), "end": round(off + 5.0, 3)})

    dur = float(segments[-1]["end"]) if segments else 0.0
    clean_words = [{"word": w["word"], "start": w["start"], "end": w["end"]} for w in words]
    return {
        "language": lang_code,
        "durationSec": dur,
        "segments": segments,
        "words": clean_words,
    }


def run_worker_loop():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception as parse_err:
            sys.stdout.write(
                WORKER_RESULT_PREFIX + json.dumps({"ok": False, "error": f"invalid request: {parse_err}"}, ensure_ascii=True) + "\n"
            )
            sys.stdout.flush()
            continue

        if req.get("cmd") == "shutdown":
            break

        job_path = req.get("job_path", "")
        try:
            with open(job_path, "r", encoding="utf-8") as jf:
                job = json.load(jf)
            result = run_job(job)
            sys.stdout.write(
                WORKER_RESULT_PREFIX + json.dumps({"ok": True, "result": result}, ensure_ascii=True) + "\n"
            )
            sys.stdout.flush()
        except Exception as exc:
            sys.stdout.write(
                WORKER_RESULT_PREFIX + json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=True) + "\n"
            )
            sys.stdout.flush()


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--worker":
        run_worker_loop()
        os._exit(0)
    with open(sys.argv[1], "r", encoding="utf-8") as _job_f:
        _job = json.load(_job_f)
    _res = run_job(_job)
    print(json.dumps(_res, ensure_ascii=True), flush=True)
    os._exit(0)
