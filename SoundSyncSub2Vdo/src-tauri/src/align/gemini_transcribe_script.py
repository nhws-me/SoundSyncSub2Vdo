import json, mimetypes, os, re, shutil, sys, tempfile, time
from google import genai

with open(sys.argv[1], "r", encoding="utf-8") as _job_f:
    _job = json.load(_job_f)

chunks = _job["chunks"]
api_key = _job["api_key"]
lang = _job.get("language", "")
silences = _job.get("silences", [])
ctc_wav_path = _job.get("ctc_wav_path", "")
vocab = [v.strip() for v in _job.get("vocabulary", []) if isinstance(v, str) and v.strip()][:1000]
lang_code = "th-TH" if lang.strip().lower() in ("", "th", "th-th") else lang.strip()


def parse_offset(s):
    if not s:
        return 0.0
    return float(str(s).rstrip("s"))


client = genai.Client(
    api_key=api_key,
    http_options={
        "api_version": "v1beta",
        "timeout": 600000,
        "client_args": {"http2": False},
    },
)
words = []
fallback_texts = []
total_chunks = len(chunks)
for ci, ch in enumerate(chunks):
    chunk_path = ch["path"]
    chunk_offset = float(ch.get("offset", 0.0))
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
                label = f" (ท่อน {ci + 1}/{total_chunks})" if total_chunks > 1 else ""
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

        chunk_words = 0
        for step in getattr(response, "steps", []) or []:
            for content in getattr(step, "content", []) or []:
                for ann in getattr(content, "annotations", []) or []:
                    if getattr(ann, "type", None) == "word_info":
                        wt = (getattr(ann, "text", "") or "").strip()
                        if wt:
                            spk = str(getattr(ann, "speaker", "") or "").strip()
                            words.append({
                                "word": wt,
                                "start": parse_offset(getattr(ann, "start_offset", "0s")) + chunk_offset,
                                "end": parse_offset(getattr(ann, "end_offset", "0s")) + chunk_offset,
                                "speaker": spk,
                                "chunk": ci,
                            })
                            chunk_words += 1
        if chunk_words == 0:
            ft = (getattr(response, "output_text", "") or "").strip()
            if ft:
                fallback_texts.append((chunk_offset, ft))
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

try:
    local_ctc = os.path.expanduser("~/.cache/huggingface/mms-300m-1130-forced-aligner")
    if words and ctc_wav_path and os.path.isfile(ctc_wav_path) and os.path.isdir(local_ctc):
        try:
            import wave, numpy as np, torch, torchaudio.functional as F, uroman
            from transformers import AutoModelForCTC, AutoTokenizer

            sys.stderr.write("กำลังซิงค์เวลาคำพูดกับเสียงจริงด้วย CTC Aligner…\n")
            sys.stderr.flush()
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
            with wave.open(ctc_wav_path, "rb") as wf:
                frames = wf.readframes(wf.getnframes())
                audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
            duration = float(len(audio)) / 16000.0
            tok = AutoTokenizer.from_pretrained(local_ctc, local_files_only=True)
            ctc_model = AutoModelForCTC.from_pretrained(local_ctc, local_files_only=True, dtype=dtype).to(device).eval()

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

            if probs_list:
                log_probs = torch.cat(probs_list, dim=1)
                ur = uroman.Uroman()
                ctc_vocab = tok.get_vocab()
                lcode = "tha" if lang_code.lower().startswith("th") else lang_code.lower()
                digit_map = {
                    "0": "ศูนย์", "1": "หนึ่ง", "2": "สอง", "3": "สาม", "4": "สี่",
                    "5": "ห้า", "6": "หก", "7": "เจ็ด", "8": "แปด", "9": "เก้า",
                    "๐": "ศูนย์", "๑": "หนึ่ง", "๒": "สอง", "๓": "สาม", "๔": "สี่",
                    "๕": "ห้า", "๖": "หก", "๗": "เจ็ด", "๘": "แปด", "๙": "เก้า",
                }
                targets = []
                w_spans = []
                for w in words:
                    wt = w["word"]
                    if lcode == "tha":
                        wt = re.sub(r"[0-9๐-๙]", lambda m: digit_map.get(m.group(0), m.group(0)), wt)
                    rom = ur.romanize_string(wt, lcode=lcode)
                    ids = [ctc_vocab[c] for c in rom if c in ctc_vocab and c != " "]
                    s_idx = len(targets)
                    targets.extend(ids)
                    w_spans.append((s_idx, len(targets)))

                if len(targets) > 0 and log_probs.shape[1] >= len(targets):
                    t_tensor = torch.tensor([targets], dtype=torch.int32)
                    aligned_tokens, scores = F.forced_align(log_probs, t_tensor, blank=0)
                    token_spans = F.merge_tokens(aligned_tokens[0], scores[0])
                    prev_en = 0.0
                    max_fi = len(frame_times) - 1
                    for w, (s_idx, e_idx) in zip(words, w_spans):
                        if e_idx > s_idx and e_idx <= len(token_spans) and max_fi >= 0:
                            f_st = min(max_fi, max(0, int(token_spans[s_idx].start)))
                            f_en = min(max_fi, max(0, int(token_spans[e_idx - 1].end) - 1))
                            st = max(prev_en, frame_times[f_st])
                            en = max(st + 0.04, frame_times[f_en] + 0.02)
                            w["start"] = round(st, 3)
                            w["end"] = round(en, 3)
                            prev_en = en
                        else:
                            w["start"] = round(prev_en, 3)
                            w["end"] = round(prev_en + 0.05, 3)
                            prev_en += 0.05
        except Exception as ctc_err:
            sys.stderr.write(f"CTC alignment skipped ({ctc_err}), using API timestamps\n")
            sys.stderr.flush()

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
    print(json.dumps({
        "language": lang_code,
        "durationSec": dur,
        "segments": segments,
        "words": clean_words,
    }, ensure_ascii=True), flush=True)
finally:
    pass
os._exit(0)
