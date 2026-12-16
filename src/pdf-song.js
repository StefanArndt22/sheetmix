// Macht aus den Textläufen eines SongSelect-Chordsheets einen Song im App-Format.
import { emptySong, looksLikeSection, sectionName, tidy } from './song.js';
import { parseChord } from './music.js';

const isRed = c => { const m = /^#(..)(..)(..)$/.exec(c || ''); if (!m) return false; const [r, g, b] = m.slice(1).map(h => parseInt(h, 16)); return r > 150 && g < 110 && b < 110; };
const chordy = s => s.trim().split(/\s+/).every(t => /^[|:]+$/.test(t) || parseChord(t) || /^\(?\d+\)?$/.test(t));
const join = a => a.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
const KEY = /(?:Key|Tonart)\s*[-–:]\s*([A-G][#b♯♭]?m?)/i;
const FOOT = /CCLI[\s-]*(?:Song|Lied)/i;

function rows(items, tol) {
  const out = [];
  for (const i of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const r = out.at(-1);
    if (r && Math.abs(r.y - i.y) <= tol) r.items.push(i); else out.push({ y: i.y, items: [i] });
  }
  for (const r of out) r.items.sort((a, b) => a.x - b.x);
  return out;
}

export function songFromPages(pages) {
  const s = emptySong(), body = [];
  let seenKey = false;
  // Fertige Leadsheets (eigene Vorlage) haben statt der SongSelect-Zeile eine Kopftabelle
  const start = rows(pages[0]?.items ?? [], 1.5).slice(0, 8).map(r => join(r.items));
  if (!start.some(t => KEY.test(t)) && /Takt\s*\d/.test(start.join(' ')) && /Tempo/.test(start.join(' '))) throw new Error('Das ist schon ein fertiges Leadsheet und lässt sich nicht zurückverwandeln. Bitte das Akkord-PDF aus SongSelect nehmen.');
  for (const [n, pg] of pages.entries()) {
    const all = rows(pg.items, 1.5);
    let top = -1, bottom = Infinity;
    const k = all.findIndex(r => KEY.test(join(r.items)));
    if (k >= 0) {
      top = all[k].y;
      if (!seenKey) {
        const t = join(all[k].items);
        s.key = KEY.exec(t)[1];
        s.tempo = /Tempo\s*[-–:]\s*([\d.,]+)/i.exec(t)?.[1] || '';
        s.time = /(?:Time|Takt\w*)\s*[-–:]\s*(\d+\/\d+)/i.exec(t)?.[1] || '';
        const head = all.slice(0, k);
        const big = Math.max(...head.flatMap(r => r.items.map(i => i.size)));
        s.title = head.filter(r => r.items.some(i => i.size > big - 1)).map(r => join(r.items)).join(' ');
        s.authors = head.filter(r => r.items.every(i => i.size <= big - 1)).map(r => join(r.items)).find(t => !/^\(/.test(t)) || '';
        seenKey = true;
      }
    }
    const f = all.findIndex(r => r.y > top && FOOT.test(join(r.items)));
    if (f >= 0) {
      bottom = all[f].y;
      const lines = all.slice(f).map(r => join(r.items));
      s.ccli ||= /(\d{3,})/.exec(lines[0])?.[1] || '';
      s.copyright ||= lines.filter(l => l.includes('©')).join(' ');
      s.license ||= lines.map(l => /(?:Licen[sc]e|Lizenz)\D*(\d+)/i.exec(l)?.[1]).find(Boolean) || '';
    }
    let items = pg.items.filter(i => i.y > top + 1 && i.y < bottom - 1);
    if (n > 0 && k < 0) items = items.filter(i => i.str.trim() !== s.title && !/^(?:Page|Seite)\s+\d+/i.test(i.str.trim()));
    for (const col of columns(items, pg.width)) body.push(...column(col));
  }
  if (!body.length) throw new Error('In diesem PDF wurde kein Text gefunden. Ist es ein eingescanntes Blatt oder eine Notenausgabe?');
  s.body = tidy(body.join('\n'));
  if (!/\[|\|/.test(s.body)) throw new Error('In diesem PDF wurden keine Akkorde gefunden. Bitte in SongSelect den Reiter „Akkorde“ herunterladen, nicht „Liedtext“.');
  return s;
}

// Zweispaltig, wenn rechts der Mitte mehrere Zeilen an derselben Kante beginnen
function columns(items, width) {
  const mid = width / 2;
  const right = items.filter(i => i.x > mid - 5);
  if (right.length < 3 || items.some(i => i.x < mid - 15 && i.x + i.w > mid + 15)) return [items];
  const edge = Math.min(...right.map(i => i.x));
  const starts = new Set(right.filter(i => i.x < edge + 2).map(i => Math.round(i.y)));
  return starts.size >= 3 ? [items.filter(i => i.x < edge - 2), right.filter(i => i.x >= edge - 2)] : [items];
}

function column(items) {
  if (!items.length) return [];
  const colored = items.some(i => isRed(i.color));
  const count = {};
  for (const i of items) if (!isRed(i.color) && !chordy(i.str) && !looksLikeSection(i.str)) count[i.font] = (count[i.font] || 0) + i.str.length;
  const lyricFont = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
  const isChord = i => colored ? isRed(i.color) : chordy(i.str) && i.font !== lyricFont;

  const sizes = items.map(i => i.size).sort((a, b) => a - b);
  const base = sizes[sizes.length >> 1];
  // Hochgestelltes (z. B. die 7 in Gm7) an den Akkord direkt davor hängen
  const chords = [], sups = [];
  for (const i of items.filter(isChord)) (i.size < base * 0.92 ? sups : chords).push({ ...i, str: i.str.trim() });
  for (const u of sups.sort((a, b) => a.x - b.x)) {
    const host = chords.filter(c => c.y - u.y > -1 && c.y - u.y < base * 0.8 && Math.abs(c.x + c.w - u.x) < base * 0.35).sort((a, b) => Math.abs(a.x + a.w - u.x) - Math.abs(b.x + b.w - u.x))[0];
    if (host) { host.str += u.str; host.w = u.x + u.w - host.x; } else chords.push(u);
  }
  const all = [...rows(chords, 1.5).map(r => ({ ...r, kind: 'chord' })), ...rows(items.filter(i => !isChord(i)), 1.5).map(r => ({ ...r, kind: 'text' }))].sort((a, b) => a.y - b.y);

  const out = [];
  for (let n = 0; n < all.length; n++) {
    const r = all[n], next = all[n + 1], text = join(r.items);
    if (r.kind === 'text') {
      const heading = looksLikeSection(text) || (r.items.every(i => i.font !== lyricFont) && text === text.toUpperCase() && /[A-ZÄÖÜ]/.test(text) && !/^\(/.test(text));
      out.push(...(heading ? ['', '# ' + sectionName(text)] : [text]));
    } else if (next?.kind === 'text' && next.y - r.y < 1.5 || r.items.some(i => i.str.includes('|'))) {
      // Taktzeile, eventuell mit Hinweis wie "(zur Bridge)" auf gleicher Höhe
      let line = join(r.items);
      if (next?.kind === 'text' && next.y - r.y < 1.5) { line += ' ' + join(next.items); n++; }
      out.push(line);
    } else if (next?.kind === 'text' && next.y - r.y < base * 1.9) {
      out.push(merge(r.items, next.items)); n++;
    } else out.push('| ' + r.items.map(i => i.str).join(' | ') + ' |');
  }
  return out;
}

function merge(chords, lyr) {
  const ins = lyr.map(() => []), tail = [];
  for (const c of chords) {
    const inside = lyr.findIndex(t => c.x > t.x + 2 && c.x < t.x + t.w - 1);
    if (inside >= 0) {
      const t = lyr[inside];
      ins[inside].push({ at: Math.round((c.x - t.x) / t.w * t.str.trim().length) + (t.str.length - t.str.trimStart().length), c });
      continue;
    }
    const k = lyr.findIndex(t => t.x >= c.x - 1.5);
    if (k < 0) tail.push(c); else ins[k].push({ at: 0, c });
  }
  let out = '';
  lyr.forEach((t, k) => {
    let p = 0, part = '';
    for (const { at, c } of ins[k].sort((a, b) => a.at - b.at)) { part += t.str.slice(p, at) + `[${c.str}]`; p = at; }
    part += t.str.slice(p);
    // SongSelect lässt nach Satzzeichen vor einem Akkord manchmal das Leerzeichen weg
    const first = part.replace(/^(\[[^\]]*\])+/, '');
    if (/[,.;:!?]$/.test(out) && /^\p{L}/u.test(first)) out += ' ';
    out += part;
  });
  return (out + tail.map(c => `[${c.str}]`).join(' ')).replace(/ {2,}/g, ' ').trimEnd();
}
