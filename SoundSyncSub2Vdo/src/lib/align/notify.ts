const NOTIFICATION_PATH = "notification.mp3";
const CHIME_VOLUME = 0.85;
const CHIME_INTERVAL_MS = 500;

let sharedCtx: AudioContext | null = null;
let decodedBuffer: AudioBuffer | null = null;
let decodePromise: Promise<AudioBuffer | null> | null = null;
let unlockRegistered = false;
const activeHtmlAudios = new Set<HTMLAudioElement>();

export function clampNotificationCount(times: number): number {
  if (!Number.isFinite(times)) return 1;
  return Math.max(1, Math.min(3, Math.floor(times)));
}

export function resolveNotificationUrl(baseUrl?: string): string {
  const base = baseUrl ?? (import.meta.env?.BASE_URL || "/");
  return `${base.endsWith("/") ? base : `${base}/`}${NOTIFICATION_PATH}`;
}

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext;
}

function ensureAudioContext(): AudioContext | null {
  if (sharedCtx && sharedCtx.state !== "closed") {
    return sharedCtx;
  }
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
    return sharedCtx;
  } catch {
    return null;
  }
}

async function ensureDecodedBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (decodedBuffer) return decodedBuffer;
  if (decodePromise) return decodePromise;
  decodePromise = (async () => {
    try {
      const res = await fetch(resolveNotificationUrl());
      if (!res.ok) return null;
      const bytes = await res.arrayBuffer();
      const buf = await ctx.decodeAudioData(bytes.slice(0));
      decodedBuffer = buf;
      return buf;
    } catch {
      return null;
    } finally {
      decodePromise = null;
    }
  })();
  return decodePromise;
}

/**
 * Unlock the Web Audio context on the first user gesture so completion chimes
 * still play reliably after long background renders or transcriptions in WebView2.
 */
export function initNotificationAudioUnlock(): void {
  if (unlockRegistered || typeof window === "undefined") return;
  unlockRegistered = true;
  const unlock = () => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    void ensureDecodedBuffer(ctx);
  };
  window.addEventListener("pointerdown", unlock, { passive: true, capture: true });
  window.addEventListener("keydown", unlock, { passive: true, capture: true });
}

function playSynthesizedChime(ctx: AudioContext): void {
  try {
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, dur: 0.14 },
      { freq: 1174.66, start: 0.11, dur: 0.24 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.22, now + n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
  } catch {
    /* ignore */
  }
}

function playViaHtmlAudio(onFail?: () => void): void {
  try {
    const audio = new Audio(resolveNotificationUrl());
    audio.volume = CHIME_VOLUME;
    activeHtmlAudios.add(audio);
    const cleanup = () => activeHtmlAudios.delete(audio);
    audio.addEventListener("ended", cleanup, { once: true });
    audio.addEventListener("error", () => {
      cleanup();
      onFail?.();
    }, { once: true });
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        cleanup();
        onFail?.();
      });
    }
  } catch {
    onFail?.();
  }
}

function playSingleChime(): void {
  const ctx = ensureAudioContext();
  if (!ctx) {
    playViaHtmlAudio();
    return;
  }

  const runWithCtx = async () => {
    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const buf = await ensureDecodedBuffer(ctx);
      if (buf && ctx.state === "running") {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buf;
        gain.gain.value = CHIME_VOLUME;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
        return;
      }
    } catch {
      /* fall through to HTMLAudio / synth fallback */
    }
    playViaHtmlAudio(() => {
      if (ctx.state === "running") {
        playSynthesizedChime(ctx);
      }
    });
  };

  void runWithCtx();
}

/** Play the bundled completion chime `times` times (1 per file, 2 when batch completes). */
export function playAlignNotificationSound(times = 1): void {
  try {
    const count = clampNotificationCount(times);
    playSingleChime();
    for (let i = 1; i < count; i++) {
      window.setTimeout(() => {
        playSingleChime();
      }, i * CHIME_INTERVAL_MS);
    }
  } catch {
    /* ignore in non-browser test environments */
  }
}

initNotificationAudioUnlock();
