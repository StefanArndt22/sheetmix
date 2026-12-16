// Zeichnet ein gesetztes Sheet als HTML (Vorschau und PDF-Druck).
import { PAGE, CHORD, SUP, BAR, NOTE_LH } from './layout.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = v => +v.toFixed(2);

export const creditLines = s => [
  [s.ccli && `CCLI-Liednr. ${s.ccli}`, s.authors].filter(Boolean).join(' · '),
  [s.copyright, s.license && `CCLI-Lizenznr. ${s.license}`].filter(Boolean).join(' · '),
].filter(Boolean);

// note steht links unter der Tonart; lay.cue = MD-Blatt mit Eingabefeldern, lay.notes = kleine Cues auf den Sheets
export function renderPages(song, label, lay, note = '') {
  return lay.pages.map((cols, i) => `<section class="page">${header(song, label, [note, lay.pages.length > 1 && `${note ? '' : 'Seite '}${i + 1}/${lay.pages.length}`].filter(Boolean).join(' '))}
${cols.map((c, k) => `<div class="col" style="left:${n(lay.geo.left + k * lay.geo.step)}pt;top:${PAGE.top}pt">${c.map(r => row(r, lay.size)).join('')}${lay.cue ? cueColumn(c, lay.size, lay.cue) : notes(lay.notes[i][k], lay.geo)}</div>`).join('')}
<div class="credits">${creditLines(song).map(l => `<div>${esc(l)}</div>`).join('')}</div></section>`).join('');
}

const notes = (list, geo) => list.flatMap(o => o.lines.map((t, j) => `<div class="n" style="left:${geo.x}pt;top:${n(o.y + j * NOTE_LH)}pt">${esc(t)}</div>`)).join('');

function cueColumn(rows, size, cue) {
  if (!rows.length) return '';
  const lh = rows[0].kind === 'pair' ? rows[0].h / 2 : rows[0].h, end = rows.at(-1);
  const box = (y, lines) => `left:${cue.x}pt;top:${n(y)}pt;width:${cue.w + 2}pt;height:${n(lines * lh)}pt;font-size:${size}pt;line-height:${n(lh)}pt`;
  let out = `<div class="rule" style="left:${cue.x - cue.rule / 2}pt;top:0;height:${n(end.y + end.h + (end.pad || 0))}pt"></div>`;
  rows.forEach((r, i) => {
    [...(r.cueLines || []), ...(r.extra || [])].forEach((t, k) => { out += `<div class="q" style="${box(r.y + k * lh, 1)}">${esc(t)}</div>`; });
    if (!(r.line >= 0)) return;
    // Höhe des Felds: so viele Zeilen, wie der Cue im Druck belegt
    let used = 0;
    if (r.cue) for (let k = i; k < rows.length && (k === i || !rows[k].cue); k++) used += (rows[k].cueLines?.length || 0) + (rows[k].extra?.length || 0);
    const own = Math.round(r.h / lh);
    out += `<textarea class="slot${r.cue ? ' on' : ''}" data-line="${r.line}" rows="1" spellcheck="false" aria-label="Cue zu ${esc(r.kind === 'head' ? r.text : r.lyric.map(l => l.text).join(' ') || 'dieser Zeile')}" style="${box(r.y, Math.max(own, used))}">${esc(r.cue || '')}</textarea>`;
  });
  return out;
}

const header = (s, label, page) => `<table class="head"><tr><td class="g k">${esc(label)}</td><td class="t" rowspan="2">${esc(s.title)}</td><td class="g a">Takt</td><td class="g b">${esc(s.time)}</td></tr>
<tr><td class="g">${esc(page)}</td><td class="g">Tempo</td><td class="g">${s.tempo ? esc(s.tempo) + ' Bpm' : ''}</td></tr></table>`;

function row(r, size) {
  const cs = size * CHORD, lh = r.kind === 'pair' ? r.h / 2 : r.h;
  if (r.kind === 'head') return `<div class="h" style="top:${n(r.y)}pt;font-size:${size}pt;line-height:${n(lh)}pt">${esc(r.text)}</div>`;
  const chords = r.chords.map(c => {
    const bar = c.bar ? `<i style="width:${n(BAR * cs)}pt;height:${n(lh)}pt"></i>` : '';
    return `<div class="c"${c.at ? ` data-at="${c.at}"` : ''} style="left:${n(c.x)}pt;top:${n(r.y)}pt;font-size:${n(cs)}pt;line-height:${n(lh)}pt">${bar}${c.parts.map(p => (p.sup ? `<sup style="font-size:${n(cs * SUP)}pt">${esc(p.t)}</sup>` : esc(p.t))).join('')}</div>`;
  }).join('');
  const ly = r.y + (r.kind === 'pair' ? lh : 0);
  const lyric = r.lyric.map(l => `<div class="l" style="left:${n(l.x)}pt;top:${n(ly)}pt;font-size:${size}pt;line-height:${n(lh)}pt">${esc(l.text)}</div>`).join('');
  return chords + lyric;
}
