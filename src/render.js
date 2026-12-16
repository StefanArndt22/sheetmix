// Zeichnet ein gesetztes Sheet als HTML (Vorschau und PDF-Druck).
import { PAGE, CHORD, SUP, BAR, colWidth } from './layout.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = v => +v.toFixed(2);

export const creditLines = s => [
  [s.ccli && `CCLI-Liednr. ${s.ccli}`, s.authors].filter(Boolean).join(' · '),
  [s.copyright, s.license && `CCLI-Lizenznr. ${s.license}`].filter(Boolean).join(' · '),
].filter(Boolean);

export function renderPages(song, label, lay) {
  return lay.pages.map((cols, i) => `<section class="page">${header(song, label, lay.pages.length > 1 ? `Seite ${i + 1}/${lay.pages.length}` : '')}
${cols.map((c, k) => `<div class="col" style="left:${n(PAGE.left + k * (colWidth(2) + PAGE.gap))}pt;top:${PAGE.top}pt">${c.map(r => row(r, lay.size)).join('')}</div>`).join('')}
<div class="credits">${creditLines(song).map(l => `<div>${esc(l)}</div>`).join('')}</div></section>`).join('');
}

const header = (s, label, page) => `<table class="head"><tr><td class="g k">${esc(label)}</td><td class="t" rowspan="2">${esc(s.title)}</td><td class="g a">Takt</td><td class="g b">${esc(s.time)}</td></tr>
<tr><td class="g">${esc(page)}</td><td class="g">Tempo</td><td class="g">${s.tempo ? esc(s.tempo) + ' Bpm' : ''}</td></tr></table>`;

function row(r, size) {
  const cs = size * CHORD, lh = r.kind === 'pair' ? r.h / 2 : r.h;
  if (r.kind === 'head') return `<div class="h" style="top:${n(r.y)}pt;font-size:${size}pt;line-height:${n(lh)}pt">${esc(r.text)}</div>`;
  const chords = r.chords.map(c => {
    const bar = c.bar ? `<i style="width:${n(BAR * cs)}pt;height:${n(lh)}pt"></i>` : '';
    return `<div class="c" style="left:${n(c.x)}pt;top:${n(r.y)}pt;font-size:${n(cs)}pt;line-height:${n(lh)}pt">${bar}${c.parts.map(p => (p.sup ? `<sup style="font-size:${n(cs * SUP)}pt">${esc(p.t)}</sup>` : esc(p.t))).join('')}</div>`;
  }).join('');
  const ly = r.y + (r.kind === 'pair' ? lh : 0);
  const lyric = r.lyric.map(l => `<div class="l" style="left:${n(l.x)}pt;top:${n(ly)}pt;font-size:${size}pt;line-height:${n(lh)}pt">${esc(l.text)}</div>`).join('');
  return chords + lyric;
}
