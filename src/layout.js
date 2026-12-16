// Setzt einen Song auf A4. Liefert Positionen in Punkt, die Vorschau/PDF und Word gemeinsam nutzen.
import { chordParts } from './music.js';
import { parseBody } from './song.js';

// Maße aus "Leadsheet Vorlage 2025.dotx"
export const PAGE = { w: 595.3, h: 841.9, left: 45.75, right: 37.45, top: 81, bottom: 31, gap: 35.4 };
const TEXT_W = PAGE.w - PAGE.left - PAGE.right;
const BODY_H = PAGE.h - PAGE.top - PAGE.bottom;
export const colWidth = cols => (cols === 1 ? TEXT_W : (TEXT_W - PAGE.gap) / 2);

export const CHORD = 11.5 / 12;   // Akkordgröße relativ zum Text
export const SUP = 0.65;
export const BAR = 0.603;         // Breite des Strichs (Symbol F0BD) in em
const LH = 1.22, GAP = 1.0, MIN = 8;

// Platz für MD-Cues rechts neben dem Text, je nach Spaltenzahl. x = Beginn in der Spalte, step = Abstand der Spalten.
// Zweispaltig nutzt das Blatt rechts etwas mehr Rand (right), so breit wie die Kopfzeile ungefähr reicht.
const CUES = {
  1: { x: 344, w: 168, gap: 14, step: 0, right: PAGE.right, space: PAGE.gap },
  2: { x: 187, w: 67, gap: 8, step: 273.75, right: 20, space: 18 },
};

// measure(text, art) -> Breite bei Schriftgröße 1; art: lyric | head | chord
export function layoutSong(song, target, opts, measure) {
  const cue = o => (opts.cues ? { line: o.line, cue: o.cue } : {});
  const sections = parseBody(song.body).map(s => ({ name: s.name, ...cue(s), blocks: s.blocks.filter(b => opts.cues || !b.only).map(b => ({ ...prepare(b, song.key, target, opts, measure), ...cue(b) })) }));
  const widthOf = cols => (opts.cues ? { text: CUES[cols].x - CUES[cols].gap - 1.5, cue: CUES[cols].w } : { text: colWidth(cols) - 1.5 });
  const max = opts.maxSize || 12;
  const colsList = opts.columns === 'auto' ? [1, 2] : [+opts.columns];
  let best = null;
  for (const cols of colsList) for (const wrap of [false, true]) for (const split of [false, true]) {
    // Word kennt nur halbe Schriftgrade, deshalb 0,5er-Schritte
    for (let size = max; size >= MIN; size -= 0.5) {
      const flow = compose(sections, size, widthOf(cols), wrap, split, measure);
      if (!flow || flow.length > cols) continue;
      // Eine Spalte bevorzugen, solange sie höchstens einen halben Punkt Schriftgröße kostet
      const score = size - (wrap ? 1 : 0) - (split ? 0.7 : 0) - (cols === 2 ? 0.6 : 0);
      if (!best || score > best.score) best = { score, size, cols, flow, wrap, split };
      break;
    }
  }
  if (!best) {
    // Passt auch klein nicht auf eine Seite: lesbar auf mehrere Seiten verteilen
    const cols = opts.columns === 'auto' ? 2 : +opts.columns, start = Math.min(max, 10);
    for (let size = start; size >= MIN && !best; size -= 0.5) {
      const flow = compose(sections, size, widthOf(cols), false, true, measure);
      if (flow) best = { size, cols, flow };
    }
    best ??= { size: start, cols, flow: compose(sections, start, widthOf(cols), true, true, measure) };
  }
  if (best.cols === 2 && best.flow.length <= 2) best.flow = balance(sections, best, widthOf(2), measure);
  const pages = [];
  for (let i = 0; i < Math.max(1, best.flow.length); i += best.cols) pages.push(best.flow.slice(i, i + best.cols));
  return { size: best.size, cols: best.cols, pages, ...(opts.cues && { cue: CUES[best.cols] }) };
}

// Zeile in unteilbare Einheiten (Wörter samt Akkorden) zerlegen
function prepare(b, key, target, opts, measure) {
  const chord = (str, bar) => {
    const parts = /^(?:%|\/{1,4}|\.|N\.?C\.?)$/i.test(str) ? [{ t: str }] : chordParts(str, key, target);
    return { parts, bar, w: CHORD * ((bar ? BAR : 0) + parts.reduce((n, p) => n + measure(p.t, 'chord') * (p.sup ? SUP : 1), 0)) };
  };
  if (b.type === 'bars') {
    const toks = b.tokens.slice();
    if (toks.at(-1)?.bar === '|') toks.pop();
    const cells = [];
    let bar = false;
    for (const t of toks) {
      if (t.bar === '|' || t.bar === '||') { bar = true; continue; }
      if (t.bar) { cells.push({ chord: { parts: [{ t: t.bar }], bar: false, w: CHORD * measure(t.bar, 'chord') } }); continue; }
      if (t.chord) { cells.push({ chord: chord(t.chord, bar), bar }); bar = false; } else cells.push({ text: t.text, w: measure(t.text, 'lyric') });
    }
    return { type: 'bars', cells };
  }
  const atoms = [];
  let glue = false;
  for (const s of b.segs) {
    let ch = s.chord !== null ? chord(s.chord, opts.bars) : null;
    const words = s.text.match(/\S+\s*|^\s+/g) || [];
    if (ch && (!words.length || /^\s/.test(words[0]))) {
      // Akkord ohne Silbe darunter: steht frei vor dem nächsten Wort bzw. am Zeilenende
      put({ chord: ch, text: '', w: 0, free: true }, glue);
      ch = null; glue = false;
      if (words.length) words.shift();
    } else if (words.length && /^\s/.test(words[0])) { words.shift(); glue = false; }
    for (const w of words) {
      const text = w.replace(/\s+$/, '');
      put({ chord: ch, text, w: measure(text, 'lyric'), space: w !== text }, glue);
      glue = w === text; ch = null;
    }
  }
  function put(item, glued) { if (glued && atoms.length) atoms.at(-1).push(item); else atoms.push([item]); }
  return { type: 'pair', atoms, space: measure(' ', 'lyric'), chords: atoms.some(a => a.some(i => i.chord)) };
}

function rowsOf(b, size, width, wrap) {
  const rows = [];
  if (b.type === 'bars') {
    const cell = 2.95 * size;
    let row = null, x = 0;
    for (const c of b.cells) {
      const w = (c.chord ? c.chord.w : c.w) * size;
      if (!row || (x + w > width && x > 0)) { rows.push(row = { chords: [], lyric: [], h: LH * size, kind: 'bars' }); x = 0; }
      if (c.chord) row.chords.push({ x, ...c.chord }); else row.lyric.push({ x, text: c.text });
      x += Math.max(w + 0.45 * size, c.bar ? cell : 0);
    }
    return rows;
  }
  let row, x, cx, pendingSpace;
  const fresh = () => { rows.push(row = { chords: [], lyric: [], h: LH * size * (b.chords ? 2 : 1), kind: b.chords ? 'pair' : 'text' }); x = cx = 0; pendingSpace = 0; };
  const place = atom => {
    const put = { chords: [], lyric: [] };
    let nx = x + pendingSpace, ncx = cx, space = 0, end = 0;
    for (const it of atom) {
      if (it.chord) {
        nx = Math.max(nx, ncx);
        put.chords.push({ x: nx, ...it.chord });
        ncx = nx + (it.chord.w + 0.3) * size;
        end = Math.max(end, nx + it.chord.w * size);
        if (it.free) nx = ncx;
      }
      if (it.text) { const from = nx; nx += it.w * size; put.lyric.push({ x: from, text: it.text, end: nx }); end = Math.max(end, nx); }
      space = it.space ? b.space * size : 0;
    }
    return { put, nx, ncx, space, end };
  };
  fresh();
  for (const atom of b.atoms) {
    let p = place(atom);
    if (p.end > width) {
      if (!wrap) return null;
      if (x > 0) { fresh(); p = place(atom); }
      if (p.end > width && atom.length === 1 && !wrap) return null;
    }
    row.chords.push(...p.put.chords);
    for (const l of p.put.lyric) {
      const prev = row.lyric.at(-1);
      // zusammenhängenden Text als ein Stück führen
      if (prev && Math.abs(prev.end + pendingSpace - l.x) < 0.01) { prev.text += (pendingSpace ? ' ' : '') + l.text; } else row.lyric.push({ x: l.x, text: l.text });
      row.lyric.at(-1).end = l.end;
      pendingSpace = 0;
    }
    x = p.nx; cx = p.ncx; pendingSpace = p.space;
  }
  // Umbrochener Rest ohne Akkord braucht keine Akkordzeile
  for (const r of rows.slice(1)) if (r.kind === 'pair' && !r.chords.length) Object.assign(r, { kind: 'text', h: LH * size });
  return rows;
}

// Zwei Spalten gleichmäßig füllen: kleinste Spaltenhöhe suchen, bei der noch alles in zwei Spalten passt
function balance(sections, { size, wrap, split, flow }, width, measure) {
  for (let limit = BODY_H * 0.1; limit < BODY_H; limit += 6) {
    const f = compose(sections, size, width, wrap, split, measure, limit);
    if (f && f.length <= 2) return f;
  }
  return flow;
}

function wrapCue(text, size, width, measure) {
  const out = [], fits = t => measure(t, 'head') * size <= width;
  for (let w of text.split(/\s+/)) {
    if (out.length && fits(out.at(-1) + ' ' + w)) { out[out.length - 1] += ' ' + w; continue; }
    // Wörter, die breiter als die Spalte sind, hart trennen
    while (!fits(w)) { let k = w.length - 1; while (k > 1 && !fits(w.slice(0, k))) k--; out.push(w.slice(0, k)); w = w.slice(k); }
    out.push(w);
  }
  return out;
}

// Verteilt Cues auf die Zeilen eines Abschnitts. Ein langer Cue läuft neben den nächsten Zeilen weiter;
// stößt er an den nächsten Cue, entstehen Zusatzzeilen (extra).
function placeCues(rows, size, width, measure) {
  let rest = [], prev = null;
  for (const r of rows) {
    if (r.cue) { if (rest.length) prev.extra = rest; rest = wrapCue(r.cue, size, width, measure); }
    r.cueLines = rest.splice(0, r.kind === 'pair' ? 2 : 1);
    prev = r;
  }
  if (rest.length) prev.extra = rest;
  for (const r of rows) r.pad = (r.extra?.length || 0) * LH * size;
}

// Verteilt die Abschnitte auf Spalten. split = Abschnitte dürfen umbrechen.
function compose(sections, size, { text: width, cue: cueWidth }, wrap, split, measure, limit = BODY_H) {
  const columns = [];
  let col = null, y = 0;
  const next = () => { columns.push(col = []); y = 0; };
  next();
  const add = (row, gap) => { col.push({ ...row, y: y + gap, gap }); y += gap + row.h + (row.pad || 0); };
  for (const s of sections) {
    const blocks = [];
    for (const b of s.blocks) { const r = rowsOf(b, size, width, wrap); if (!r) return null; if (b.line !== undefined) Object.assign(r[0], { line: b.line, cue: b.cue }); blocks.push(r); }
    const head = s.name ? [{ kind: 'head', text: s.name, h: LH * size, chords: [], lyric: [], line: s.line, cue: s.cue }] : [];
    if (head.length && measure(s.name, 'head') * size > width) return null;
    if (s.line !== undefined) placeCues([...head, ...blocks.flat()], size, cueWidth, measure);
    const high = rs => rs.reduce((n, r) => n + r.h + (r.pad || 0), 0);
    const total = high(head) + blocks.reduce((n, r) => n + high(r), 0);
    const gap = () => (col.length ? GAP * size : 0);
    if (y + gap() + total <= limit) { let g = gap(); for (const r of [...head, ...blocks.flat()]) { add(r, g); g = 0; } continue; }
    if (!split || total <= limit * 0.25) {
      if (total > limit) return null;
      next();
      for (const r of [...head, ...blocks.flat()]) add(r, 0);
      continue;
    }
    const units = blocks.length ? [[...head, ...blocks[0]], ...blocks.slice(1)] : [head];
    units.forEach((u, i) => {
      let g = i ? 0 : gap();
      if (y + g + high(u) > limit) { next(); g = 0; }
      for (const r of u) { add(r, g); g = 0; }
    });
  }
  return columns.filter(c => c.length);
}
