// Setzt einen Song auf A4. Liefert Positionen in Punkt, die Vorschau/PDF und Word gemeinsam nutzen.
import { chordParts } from './music.js';
import { parseBody } from './song.js';

// Maße aus der Wordvorlage, wie im fertigen Leadsheet: Kopf oben am Rand, Text ab 70,85 pt
export const PAGE = { w: 595.3, h: 841.9, left: 45.75, right: 37.45, head: 14.15, top: 70.85, bottom: 31, gap: 35.4 };
export const BODY_H = PAGE.h - PAGE.top - PAGE.bottom;

export const CHORD = 11 / 12;     // Akkordgröße relativ zum Text
export const SUP = 0.65;
export const BAR = 0.603;         // Breite des Strichs (Symbol F0BD) in em
export const NOTE = 8, NOTE_LH = 9.76;   // Cues auf den Sheets
const LH = 1.22, MEASURE = 3.9;

// left = Beginn der ersten Spalte, step = Abstand der Spalten, text = Breite des Textes,
// x/w = Platz der Cues ab Spaltenbeginn, gap = Abstand der Abschnitte relativ zur Schrift
// Sheets: Tabelle wie in der Vorlage, Text 4542 und Cues 998 Twips breit, immer ab 31,3 pt plus Zellenrand
const SHEET = {
  1: { left: 36.7, step: 0, text: 489, x: 500.85, w: 44.5, gap: LH },
  2: { left: 36.7, step: 273.75, text: 215.3, x: 227.1, w: 44.5, gap: LH },
};
// MD-Blatt: große Cues. Zweispaltig nutzt es rechts etwas mehr Rand (right), so breit wie die Kopfzeile ungefähr reicht.
const MD = {
  1: { left: PAGE.left, step: 0, text: 328.5, x: 344, w: 168, rule: 14, right: PAGE.right, space: PAGE.gap, gap: 1 },
  2: { left: PAGE.left, step: 273.75, text: 177.5, x: 187, w: 67, rule: 8, right: 20, space: 18, gap: 1 },
};

// measure(text, art) -> Breite bei Schriftgröße 1; art: lyric | head | chord
export function layoutSong(song, target, opts, measure) {
  const cols = +opts.columns === 1 ? 1 : 2, geo = (opts.cues ? MD : SHEET)[cols];
  const sections = (opts.cues ? parseBody(song.body).map(s => ({ ...s, big: true })) : parseBody(song.body).map(withNotes))
    .map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...prepare(b, song.key, target, opts, measure), line: b.line, cue: b.cue, note: b.note })) }));
  const max = opts.maxSize || 12, min = opts.cues ? 8 : 9;
  let best = null;
  for (const wrap of [false, true]) for (const split of [false, true]) {
    // Word kennt nur halbe Schriftgrade, deshalb 0,5er-Schritte
    for (let size = max; size >= min; size -= 0.5) {
      const flow = compose(sections, size, geo, wrap, split, measure);
      if (!flow || flow.length > cols) continue;
      const score = size - (wrap ? 1.1 : 0) - (split ? 0.7 : 0);
      if (!best || score > best.score) best = { score, size, flow, wrap, split };
      break;
    }
  }
  // Passt auch klein nicht auf eine Seite: groß auf zwei Seiten, notfalls mehr
  for (const split of [false, true]) for (let size = max; size >= min && !best; size -= 0.5) {
    const flow = compose(sections, size, geo, true, split, measure);
    if (flow && flow.length <= 2 * cols) best = { size, flow };
  }
  best ??= { size: max, flow: compose(sections, max, geo, true, true, measure) };
  // Das MD-Blatt füllt beide Spalten gleichmäßig, die Sheets wie in Word zuerst die linke
  if (opts.cues && cols === 2 && best.flow.length <= 2) best.flow = balance(sections, best, geo, measure);
  const pages = [];
  for (let i = 0; i < Math.max(1, best.flow.length); i += cols) pages.push(best.flow.slice(i, i + cols));
  return { size: best.size, cols, pages, geo, ...(opts.cues ? { cue: geo } : { notes: pages.map(p => p.map(c => notesOf(c, best.size, geo.w, measure))) }) };
}

// Cues für die Sheets: hängen an der Überschrift oder Zeile. Zeilen, die nur aus einem Cue bestehen, rutschen zur Zeile davor
function withNotes(s) {
  const out = { ...s, note: s.cue, blocks: [] };
  for (const b of s.blocks) {
    const to = out.blocks.at(-1) || out;
    if (b.only) to.note = [to.note, b.cue].filter(Boolean).join('\n'); else out.blocks.push({ ...b, note: b.cue });
  }
  if (!s.name && out.blocks.length) out.blocks[0].note = [out.note, out.blocks[0].note].filter(Boolean).join('\n');
  return out;
}

// Kleine Cues neben ihre Zeile setzen; was sich überlappen würde, rutscht nach unten
function notesOf(rows, size, width, measure) {
  const out = [];
  let end = 0;
  for (const r of rows) {
    if (!r.note) continue;
    const lines = r.note.split('\n').flatMap(t => wrapCue(t, NOTE, width, measure, 'lyric')), y = Math.max(end, r.y + 0.25 * size);
    out.push({ y, lines }); end = y + lines.length * NOTE_LH;
  }
  end = BODY_H;
  for (const o of out.toReversed()) { o.y = Math.max(0, Math.min(o.y, end - o.lines.length * NOTE_LH)); end = o.y; }
  return out;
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
  let glue = false, nr = 0;
  for (const s of b.segs) {
    // at = Zeile und Nummer des Akkords, damit ein Klick auf dem Blatt ihn im Text wiederfindet
    let ch = s.chord !== null ? { ...chord(s.chord, opts.bars && !s.plain), at: `${b.line}:${nr++}` } : null;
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
    // Takte beginnen in gleichen Abständen, weitere Akkorde im Takt stehen direkt dahinter
    let row = null, x = 0, from = null;
    for (const c of b.cells) {
      const w = (c.chord ? c.chord.w : c.w) * size;
      if (c.bar && from !== null) x = Math.max(x, from + MEASURE * size);
      if (!row || (x + w > width && x > 0)) { rows.push(row = { chords: [], lyric: [], h: LH * size, kind: 'bars' }); x = 0; }
      if (c.chord) row.chords.push({ x, ...c.chord }); else row.lyric.push({ x, text: c.text });
      if (c.bar || x === 0) from = x;
      x += w + 0.9 * size;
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
function balance(sections, { size, wrap, split, flow }, geo, measure) {
  for (let limit = BODY_H * 0.1; limit < BODY_H; limit += 6) {
    const f = compose(sections, size, geo, wrap, split, measure, limit);
    if (f && f.length <= 2) return f;
  }
  return flow;
}

function wrapCue(text, size, width, measure, kind = 'head') {
  const out = [], fits = t => measure(t, kind) * size <= width;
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
function compose(sections, size, { text: width, w: cueWidth, gap: space }, wrap, split, measure, limit = BODY_H) {
  const columns = [];
  let col = null, y = 0;
  const next = () => { columns.push(col = []); y = 0; };
  next();
  const add = (row, gap) => { col.push({ ...row, y: y + gap, gap }); y += gap + row.h + (row.pad || 0); };
  for (const s of sections) {
    const blocks = [];
    for (const b of s.blocks) { const r = rowsOf(b, size, width, wrap); if (!r) return null; Object.assign(r[0], s.big ? { line: b.line, cue: b.cue } : { note: b.note }); blocks.push(r); }
    const head = s.name ? [{ kind: 'head', text: s.name, h: LH * size, chords: [], lyric: [], ...(s.big ? { line: s.line, cue: s.cue } : { note: s.note }) }] : [];
    if (head.length && measure(s.name, 'head') * size > width) return null;
    if (s.big) placeCues([...head, ...blocks.flat()], size, cueWidth, measure);
    const high = rs => rs.reduce((n, r) => n + r.h + (r.pad || 0), 0);
    const total = high(head) + blocks.reduce((n, r) => n + high(r), 0);
    const gap = () => (col.length ? space * size : 0);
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
