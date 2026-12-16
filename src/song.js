// Textformat der App: "# ABSCHNITT", Akkorde in [Klammern] vor der Silbe, [-G] = ohne roten Strich davor,
// reine Akkordzeilen mit Taktstrichen: "| F | Bb | C |",
// MD-Cues in geschweiften Klammern am Ende einer Zeile: "# CHORUS {Piano only}"
import { parseChord } from './music.js';

const BAR = /^(?:\|{1,2}:?|:\|{1,2}:?|\|\]|%|\/{1,4}|\.)$/;
const isBar = t => /^[|:\]]+$/.test(t);

const CUE = /\s*\{([^{}]*)\}\s*$/;
// Cue einer Zeile setzen oder (leer) entfernen; line zählt ab 0
export function setCue(body, line, cue) {
  const lines = body.replace(/\r/g, '').split('\n'), c = cue.replace(/\{/g, '(').replace(/\}/g, ')').replace(/\s+/g, ' ').trim();
  const text = lines[line].replace(CUE, '').trimEnd();
  lines[line] = c ? `${text} {${c}}`.trimStart() : text;
  return lines.join('\n');
}

// Roten Strich vor dem n-ten Akkord einer Zeile an- oder ausschalten
export function toggleBar(body, line, n) {
  const lines = body.replace(/\r/g, '').split('\n');
  let i = 0;
  lines[line] = lines[line].replace(/\[(-?)([^\]]+)\]/g, (all, minus, c) => (i++ === n ? `[${minus ? '' : '-'}${c}]` : all));
  return lines.join('\n');
}

export function parseBody(text) {
  const sections = [];
  let cur = null;
  const open = (name, line = -1, cue = '') => sections.push(cur = { name, line, cue, blocks: [] });
  for (const [i, raw] of (text || '').replace(/\r/g, '').split('\n').entries()) {
    const line = raw.replace(CUE, '').trimEnd(), cue = (CUE.exec(raw)?.[1] || '').trim();
    if (!line.trim() && !cue) continue;
    const h = /^\s*#\s*(.*)$/.exec(line);
    if (h) { open(h[1].trim(), i, cue); continue; }
    if (!cur) open('');
    cur.blocks.push({ ...parseLine(line), line: i, cue, only: !line.trim() });
  }
  return sections;
}

export function parseLine(line) {
  const segs = [];
  const add = text => segs.push(chord?.[0] === '-' ? { chord: chord.slice(1).trim(), text, plain: true } : { chord, text });
  let last = 0, chord = null;
  for (const m of line.matchAll(/\[([^\]]+)\]/g)) {
    const text = line.slice(last, m.index);
    if (chord !== null || text) add(text);
    chord = m[1].trim(); last = m.index + m[0].length;
  }
  add(line.slice(last));
  const hasText = segs.some(s => /[^\s|]/.test(s.text));
  if (segs.some(s => s.chord !== null) && hasText) return { type: 'pair', segs };

  const tokens = tokenize(line.replace(/\[-?([^\]]+)\]/g, ' $1 '), /[[|]/.test(line));
  const ok = tokens.some(t => t.chord) && tokens.every(t => !t.text || /^[(x\d×]/i.test(t.text));
  if (ok) return { type: 'bars', tokens };
  return { type: 'pair', segs: [{ chord: null, text: line.trim() }] };
}

// Akkorde, die nicht gelesen und deshalb nicht transponiert werden können
export function unknownChords(body) {
  const ok = t => /^(?:%|\/{1,4}|\.|N\.?C\.?)$/i.test(t) || parseChord(t.replace(/^\((.+)\)$/, '$1'), true), out = new Set();
  for (const b of parseBody(body).flatMap(s => s.blocks)) {
    if (b.type === 'bars') continue;
    for (const s of b.segs) if (s.chord !== null && !ok(s.chord)) out.add(s.chord);
    // Taktzeile, die wegen eines unbekannten Akkords als Text durchgeht
    const only = b.segs.length === 1 && b.segs[0].chord === null && /^\s*\|/.test(b.segs[0].text) ? b.segs[0].text : '';
    for (const t of tokenize(only, true)) if (t.text && !/^[(x\d×]/i.test(t.text)) out.add(t.text);
  }
  return [...out];
}

function tokenize(line, loose) {
  const out = [];
  for (const m of line.replace(/(:?\|+:?)/g, ' $1 ').matchAll(/\([^)]*\)|\S+/g)) {
    const t = m[0];
    if (BAR.test(t)) out.push(isBar(t) ? { bar: t } : { chord: t });
    else if (parseChord(t, loose) || /^N\.?C\.?$/i.test(t)) out.push({ chord: t });
    else out.push({ text: t });
  }
  return out;
}

// Abschnittsnamen auf die Schreibweise der Vorlage bringen
const NAMES = [
  [/^(?:VERSE|STROPHE|VERS)\b/, 'VERS'], [/^(?:REFRAIN|REF|CHORUS)\b/, 'CHORUS'],
  [/^(?:PRE[\s-]?CHORUS|PRE[\s-]?REFRAIN|VORREFRAIN)\b/, 'PRE-CHORUS'],
  [/^(?:ZWISCHENSPIEL|INTERLUDE|TURNAROUND)\b/, 'INTERLUDE'], [/^(?:VORSPIEL|EINLEITUNG|INTRO)\b/, 'INTRO'],
  [/^(?:NACHSPIEL|SCHLUSS|ENDING|ENDE|OUTRO)\b/, 'OUTRO'], [/^(?:INSTRUMENTAL)\b/, 'INSTRUMENTAL'], [/^BRIDGE\b/, 'BRIDGE'],
];
export function sectionName(s) {
  const u = s.trim().replace(/:$/, '').toUpperCase().replace(/ẞ/g, 'SS');
  for (const [re, to] of NAMES) if (re.test(u)) return u.replace(re, to);
  return u;
}
export const looksLikeSection = s => NAMES.some(([re]) => re.test(s.trim().toUpperCase())) && s.trim().split(/\s+/).length <= 4;

export const emptySong = () => ({ title: '', key: '', tempo: '', time: '', authors: '', ccli: '', copyright: '', license: '', body: '' });

// ChordPro (.cho/.pro/.txt) einlesen
export function parseChordPro(src) {
  const s = emptySong(), out = [];
  for (const raw of src.replace(/\r/g, '').split('\n')) {
    const m = /^\s*\{\s*([^:}]+?)\s*(?::\s*(.*?))?\s*\}?\s*$/.exec(raw);
    if (!raw.trim().startsWith('{') || !m) {
      const c = /CCLI(?:[- ]?(?:Song|Lied\w*))?\s*(?:#|Nr\.?)\s*(\d+)/i.exec(raw);
      if (c && !raw.includes('[')) { /Licen[sc]e|Lizenz/i.test(raw) ? s.license = c[1] : s.ccli = c[1]; continue; }
      if (!/^\s*#/.test(raw) || looksLikeSection(raw.replace(/^\s*#/, ''))) out.push(raw);
      continue;
    }
    const k = m[1].toLowerCase(), v = (m[2] || '').replace(/^\[|\]$/g, '');
    if (k === 'title' || k === 't') s.title = v;
    else if (k === 'key') s.key = v;
    else if (k === 'tempo') s.tempo = v;
    else if (k === 'time') s.time = v;
    else if (k === 'artist' || k === 'composer' || k === 'subtitle' || k === 'st') s.authors ||= v;
    else if (k === 'copyright') s.copyright = v;
    else if (k === 'ccli') s.ccli = v;
    else if (/^(c|comment|ci|cb)$/.test(k) && v) out.push('', '# ' + sectionName(v));
    else if (/^(start_of_|so)/.test(k)) {
      const d = { v: 'VERS', c: 'CHORUS', b: 'BRIDGE' }[k.replace(/^start_of_|^so/, '')[0]];
      if (v || d) out.push('', '# ' + sectionName(v || d));
    }
  }
  s.body = tidy(out.join('\n'));
  return s;
}
export const tidy = t => t.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
