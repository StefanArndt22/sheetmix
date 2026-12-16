// WAV-Dateien blockweise lesen, ohne sie ganz in den Speicher zu laden.
export async function wavInfo(blob) {
  const at = async (o, n) => new DataView(await blob.slice(o, o + n).arrayBuffer());
  const tag = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (blob.size < 44) return null;
  const head = await at(0, 12);
  if (tag(head, 0) !== 'RIFF' || tag(head, 8) !== 'WAVE') return null;
  let pos = 12, fmt = null;
  while (pos + 8 <= blob.size) {
    const h = await at(pos, 8), id = tag(h, 0), len = h.getUint32(4, true);
    if (id === 'fmt ') {
      const f = await at(pos + 8, Math.min(len, 40));
      let code = f.getUint16(0, true);
      if (code === 0xFFFE && f.byteLength >= 26) code = f.getUint16(24, true);
      fmt = { float: code === 3, channels: f.getUint16(2, true), rate: f.getUint32(4, true), align: f.getUint16(12, true), bits: f.getUint16(14, true) };
      const ok = (code === 1 && [16, 24, 32].includes(fmt.bits)) || (code === 3 && [32, 64].includes(fmt.bits));
      if (!ok) return null;
    } else if (id === 'data' && fmt) {
      // Manche Programme schreiben bei "data" keine oder eine zu große Länge
      const bytes = Math.min(len || Infinity, blob.size - pos - 8);
      return { ...fmt, offset: pos + 8, frames: Math.floor(bytes / fmt.align) };
    }
    pos += 8 + len + (len & 1);
  }
  return null;
}

// Rohdaten in Fließkommawerte je Kanal. Mono liefert links und rechts dasselbe.
export function decodeFrames(buffer, info) {
  const { align, channels, bits, float } = info, v = new DataView(buffer), n = Math.floor(buffer.byteLength / align), w = bits / 8;
  const read = float ? (bits === 32 ? o => v.getFloat32(o, true) : o => v.getFloat64(o, true))
    : bits === 16 ? o => v.getInt16(o, true) / 32768
    : bits === 24 ? o => ((v.getInt8(o + 2) << 16) | v.getUint16(o, true)) / 8388608
    : o => v.getInt32(o, true) / 2147483648;
  const L = new Float32Array(n), R = channels > 1 ? new Float32Array(n) : L;
  for (let i = 0, o = 0; i < n; i++, o += align) { L[i] = read(o); if (channels > 1) R[i] = read(o + w); }
  return { L, R, n };
}

export async function readFrames(stem, start, count) {
  const { info, blob } = stem, n = Math.min(count, info.frames - start);
  if (n <= 0) return null;
  return decodeFrames(await blob.slice(info.offset + start * info.align, info.offset + (start + n) * info.align).arrayBuffer(), info);
}

export function wavBlob(channels, rate) {
  const n = channels[0].length, c = Math.min(2, channels.length), b = new DataView(new ArrayBuffer(44 + n * c * 2));
  const s = (o, t) => [...t].forEach((x, i) => b.setUint8(o + i, x.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + n * c * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, c, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * c * 2, true); b.setUint16(32, c * 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * c * 2, true);
  const d = new Int16Array(b.buffer, 44);
  for (let i = 0, o = 0; i < n; i++) for (let k = 0; k < c; k++) d[o++] = Math.max(-32768, Math.min(32767, Math.round(channels[k][i] * 32767)));
  return new Blob([b.buffer], { type: 'audio/wav' });
}
