// Voice Text: voice-backed messages. Port of voicetext server/public/chat/voice-core.js + voice-record.js.
// Payload: 12-byte IV | AES-256-GCM( u32 header length | header JSON | audio ).

export const VOICE_BASE: string =
  (import.meta.env.VITE_VOICE_BASE as string | undefined) ||
  'https://voicetext.voicetext-worker.workers.dev';

export type Segment = { text: string; start_ms: number; end_ms: number };
export type VoiceHeader = {
  v: number;
  mime?: string;
  duration_ms?: number;
  transcript?: string;
  timing?: 'recognizer' | 'estimated';
  recognizer?: string;
  created_at?: string;
  segments?: Segment[];
};
export type VoiceLink = {
  text: string;
  durationLabel: string;
  base: string;
  id: string;
  key: string;
  link: string;
};

const LINK_LINE =
  /(?:^|\n|[ \t]+)(?:\uD83D\uDD0A[ \t]*)?(?:Hear original(?:[ \t]*·[ \t]*([^:\n]*))?:[ \t]*)?(https?:\/\/[^\s/]+(?:\/[^\s/]+)*?\/a\/([A-Za-z0-9_-]{22})#k=([A-Za-z0-9_-]{43}))[ \t]*$/;

export function parseVoice(body: unknown): VoiceLink | null {
  if (typeof body !== 'string') return null;
  const m = body.match(LINK_LINE);
  if (!m || m.index === undefined) return null;
  const url = new URL(m[2]);
  return {
    text: body.slice(0, m.index).trimEnd(),
    durationLabel: (m[1] || '').trim(),
    base: url.origin + url.pathname.replace(/\/a\/[^/]+$/, ''),
    id: m[3],
    key: m[4],
    link: m[2],
  };
}

const b64urlToBytes = (s: string) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export const normalize = (s?: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
export function formatDuration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

type Loaded = { header: VoiceHeader; url: string };
const cache = new Map<string, Promise<Loaded>>();

export function loadVoice(voice: VoiceLink): Promise<Loaded> {
  let p = cache.get(voice.id);
  if (!p) {
    p = (async () => {
      let res: Response | undefined;
      for (let i = 0; i < 10; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        res = await fetch(`${voice.base}/api/blobs/${voice.id}`, { cache: 'no-store' });
        if (res.status !== 404) break;
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => {
          setTimeout(r, 3000);
        }); // may still be uploading
      }
      if (!res || !res.ok)
        throw new Error(res?.status === 404 ? 'not_found' : `http_${res?.status}`);
      const blob = new Uint8Array(await res.arrayBuffer());
      const key = await crypto.subtle.importKey('raw', b64urlToBytes(voice.key), 'AES-GCM', false, [
        'decrypt',
      ]);
      const plain = new Uint8Array(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12) }, key, blob.slice(12))
      );
      const n = new DataView(plain.buffer).getUint32(0);
      const header = JSON.parse(new TextDecoder().decode(plain.slice(4, 4 + n))) as VoiceHeader;
      const url = URL.createObjectURL(
        new Blob([plain.slice(4 + n)], { type: header.mime || 'audio/mp4' })
      );
      return { header, url };
    })();
    p.catch(() => cache.delete(voice.id));
    cache.set(voice.id, p);
  }
  return p;
}

// One audio element for the whole app: starting a clip stops any other.
type Current = {
  id: string;
  stopAt: number | null;
  onTime?: (ms: number, playing: boolean) => void;
  onState?: (playing: boolean) => void;
};
const audio = new Audio();
let current: Current | null = null;
audio.addEventListener('timeupdate', () => {
  if (!current) return;
  if (current.stopAt !== null && audio.currentTime >= current.stopAt) audio.pause();
  current.onTime?.(audio.currentTime * 1000, !audio.paused);
});
['play', 'pause', 'ended'].forEach((ev) =>
  audio.addEventListener(ev, () => current?.onState?.(!audio.paused && !audio.ended))
);
const watchStop = () => {
  if (!current || current.stopAt === null || audio.paused) return;
  if (audio.currentTime >= current.stopAt) {
    audio.pause();
    return;
  }
  requestAnimationFrame(watchStop);
};
audio.addEventListener('play', () => requestAnimationFrame(watchStop));

export function playVoice(
  id: string,
  url: string,
  opts: {
    from?: number;
    to?: number | null;
    onTime?: Current['onTime'];
    onState?: Current['onState'];
  } = {}
) {
  const { from = 0, to = null, onTime, onState } = opts;
  if (current && current.id !== id) {
    audio.pause();
    current.onState?.(false);
    current.onTime?.(-1, false);
  }
  current = { id, stopAt: to === null ? null : to / 1000 + 0.15, onTime, onState };
  if (audio.src !== url) audio.src = url;
  audio.currentTime = Math.max(0, from / 1000 - 0.05);
  return audio.play();
}
export function pauseIfPlaying(id: string): boolean {
  if (current?.id === id && !audio.paused) {
    audio.pause();
    return true;
  }
  return false;
}

// ---------- recording ----------
const SILENT_PEAK = 0.01;
export type Recording = {
  audio: Blob;
  mime: string;
  durationMs: number;
  silent: boolean;
  peak: number;
  text?: string;
  segments?: Segment[];
  timing?: 'recognizer' | 'estimated';
  recognizer?: string;
};

export const canRecord = () =>
  Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);

function pickMime() {
  return (
    ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) =>
      MediaRecorder.isTypeSupported(t)
    ) ?? ''
  );
}

export async function startRecording(onTick?: (ms: number) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
  const track = stream.getAudioTracks()[0];
  const mime = pickMime();
  const recorder = new MediaRecorder(
    stream,
    mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : {}
  );
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  let peak = 0;
  let metering = true;
  const t0 = performance.now();
  const meter = () => {
    if (!metering) return;
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    buf.forEach((v) => {
      sum += v * v;
    });
    peak = Math.max(peak, Math.sqrt(sum / buf.length));
    onTick?.(performance.now() - t0);
    requestAnimationFrame(meter);
  };
  recorder.start(1000);
  requestAnimationFrame(meter);
  const release = () => {
    metering = false;
    track.stop();
    ctx.close().catch(() => undefined);
  };
  return {
    async stop(): Promise<Recording> {
      const durationMs = Math.round(performance.now() - t0);
      const stopped = new Promise((r) => {
        recorder.onstop = r;
      });
      recorder.stop();
      await stopped;
      release();
      const audioMime = recorder.mimeType || mime || 'audio/webm';
      return {
        audio: new Blob(chunks, { type: audioMime }),
        mime: audioMime,
        durationMs,
        silent: peak < SILENT_PEAK,
        peak,
      };
    },
    cancel() {
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    },
  };
}

/** Trade a Matrix OpenID token for an upload pass (see voicetext server/src/upload-auth.js). */
export async function getUploadPass(openId: object, base = VOICE_BASE): Promise<string> {
  const res = await fetch(`${base}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(openId),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 403 && json.error === 'not_allowed') {
    throw new Error('Voice messages are not turned on for this account.');
  }
  if (!res.ok) throw new Error(json.error || `session failed (${res.status})`);
  return json.token;
}

export async function transcribe(
  rec: Recording,
  pass: string,
  base = VOICE_BASE
): Promise<Recording> {
  const res = await fetch(`${base}/api/transcribe`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${pass}`,
      'Content-Type': rec.mime,
      'X-Language': navigator.language || '',
    },
    body: rec.audio,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `transcription failed (${res.status})`);
  const segments = ((json.segments || []) as Segment[]).map((s) => ({
    text: s.text,
    start_ms: Math.min(s.start_ms, rec.durationMs),
    end_ms: Math.min(s.end_ms, rec.durationMs),
  }));
  return {
    ...rec,
    text: json.text || '',
    segments,
    timing: json.timing || 'estimated',
    recognizer: json.model || 'whisper',
  };
}

export async function publishVoice(rec: Recording, pass: string, base = VOICE_BASE) {
  const header: VoiceHeader = {
    v: 1,
    mime: rec.mime,
    duration_ms: rec.durationMs,
    transcript: rec.text,
    timing: rec.timing,
    recognizer: rec.recognizer,
    created_at: new Date().toISOString(),
    segments: rec.segments,
  };
  const h = new TextEncoder().encode(JSON.stringify(header));
  const audioBytes = new Uint8Array(await rec.audio.arrayBuffer());
  const plain = new Uint8Array(4 + h.length + audioBytes.length);
  new DataView(plain.buffer).setUint32(0, h.length);
  plain.set(h, 4);
  plain.set(audioBytes, 4 + h.length);
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const blob = new Uint8Array(12 + ct.length);
  blob.set(iv);
  blob.set(ct, 12);
  const id = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const res = await fetch(`${base}/api/blobs/${id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${pass}`, 'Content-Type': 'application/octet-stream' },
    body: blob,
  });
  if (!res.ok) throw new Error(`upload failed (${res.status})`);
  const link = `${base}/a/${id}#k=${b64url(keyBytes)}`;
  return {
    id,
    link,
    line: `\uD83D\uDD0A Hear original · ${formatDuration(rec.durationMs)}: ${link}`,
  };
}

export async function revokeVoice(id: string, pass: string, base = VOICE_BASE) {
  await fetch(`${base}/api/blobs/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${pass}` },
  });
}

// Pending voice per composer: the upload runs while the user edits the text; send() waits for it.
type Published = { id: string; line: string };
type Pending = { upload: Promise<Published>; pass: string };
const pending = new Map<string, Pending>();
const takenListeners = new Set<(composerId: string) => void>();

export const setPendingVoice = (composerId: string, p: Pending) => {
  p.upload.catch(() => undefined); // a failed upload is reported by the caller
  pending.set(composerId, p);
};

/** Drops the attached voice and deletes its upload, if it got that far. */
export async function removePendingVoice(composerId: string) {
  const p = pending.get(composerId);
  pending.delete(composerId);
  if (!p) return;
  const published = await p.upload.catch(() => null);
  if (published) await revokeVoice(published.id, p.pass).catch(() => undefined);
}

export const onVoiceTaken = (fn: (composerId: string) => void) => {
  takenListeners.add(fn);
  return () => {
    takenListeners.delete(fn);
  };
};

/** For send(): the link line to append, or null. A failed upload sends the text alone. */
export async function takeVoiceLine(composerId: string): Promise<string | null> {
  const p = pending.get(composerId);
  pending.delete(composerId);
  if (!p) return null;
  takenListeners.forEach((fn) => fn(composerId));
  const published = await p.upload.catch(() => null);
  return published?.line ?? null;
}
