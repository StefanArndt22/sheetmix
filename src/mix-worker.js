// Rechnet im Hintergrund: Spitzenpegel ermitteln und MP3 kodieren.
import { Mp3Encoder } from '@breezystack/lamejs';
import { mixDown, peaks, scaleFor } from './mix.js';

function id3(title, album) {
  const frame = (id, t) => {
    const d = new Uint8Array(3 + t.length * 2), v = new DataView(d.buffer);
    d.set([1, 0xFF, 0xFE]);
    for (let i = 0; i < t.length; i++) v.setUint16(3 + i * 2, t.charCodeAt(i), true);
    const h = new Uint8Array(10);
    h.set([...id].map(c => c.charCodeAt(0)));
    new DataView(h.buffer).setUint32(4, d.length);
    return [h, d];
  };
  const parts = [...frame('TIT2', title), ...frame('TALB', album)], n = parts.reduce((a, p) => a + p.length, 0);
  return [new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]), ...parts];
}

onmessage = async ({ data: j }) => {
  try {
    if (j.type === 'peaks') return postMessage({ done: await peaks(j.stems, j.gains, j.from, j.to, p => postMessage({ progress: p })) });
    const scale = j.scale ?? scaleFor((await peaks(j.stems, [j.gains], j.from, j.to))[0]);
    const enc = new Mp3Encoder(2, j.rate, 192), out = id3(j.title, j.album);
    const pcm = f => {
      const o = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) o[i] = Math.max(-32768, Math.min(32767, Math.round(f[i] * scale * 32767)));
      return o;
    };
    await mixDown(j.stems, [j.gains], j.from, j.to, ([[L, R]], pos) => {
      out.push(new Uint8Array(enc.encodeBuffer(pcm(L), pcm(R))));
      postMessage({ progress: (pos - j.from) / (j.to - j.from) });
    });
    out.push(new Uint8Array(enc.flush()));
    postMessage({ done: new Blob(out, { type: 'audio/mpeg' }) });
  } catch (e) { postMessage({ error: e.message || String(e) }); }
};
