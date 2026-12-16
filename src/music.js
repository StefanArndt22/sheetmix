// Akkorde lesen, transponieren und in Stufen umrechnen.
const LETTERS = 'CDEFGAB';
const SEMI = [0, 2, 4, 5, 7, 9, 11];
const mod = (a, b) => ((a % b) + b) % b;
const centre = n => mod(n + 6, 12) - 6;
const acc = s => [...(s || '')].reduce((n, c) => n + (c === '#' || c === '♯' ? 1 : -1), 0);
const accStr = n => (n > 0 ? '#'.repeat(n) : 'b'.repeat(-n));
const pc = n => mod(SEMI[n.l] + n.a, 12);
const note = s => ({ l: LETTERS.indexOf(s[0]), a: acc(s.slice(1)) });
const noteStr = n => LETTERS[n.l] + accStr(n.a);

// Stufe je Halbton, wenn die notierte Schreibweise exotisch ist (z. B. #3 -> 4)
const PLAIN = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [3, 1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];
const SIMPLE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].map(note);

export const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const MINOR_KEYS = ['Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m'];

export function parseKey(s) {
  const m = /^\s*([A-G])([#b♯♭]?)\s*(m(?!aj)|min|-?\s*moll)?/i.exec(s || '');
  if (!m) return null;
  const tonic = { l: LETTERS.indexOf(m[1].toUpperCase()), a: acc(m[2]) };
  const minor = !!m[3];
  // Bezugston ist immer die Dur-Tonika. In Moll also die Paralleltonart, dort ist Moll die 6m.
  let ref = tonic;
  if (minor) { ref = { l: (tonic.l + 2) % 7, a: 0 }; ref.a = centre(pc(tonic) + 3 - SEMI[ref.l]); }
  return { name: noteStr(tonic) + (minor ? 'm' : ''), tonic, minor, ref };
}
export const keyLabel = s => { const k = parseKey(s); return k ? noteStr(k.tonic) + (k.minor ? '-Moll' : '-Dur') : (s || ''); };

const SUFFIX = /^(?:maj|ma(?=\d)|min|dim|aug|sus|add|omit|no|alt|[mM°øoΔ△*+\-#b♯♭(),\d])*$/;
// loose: für Stellen, an denen sicher ein Akkord steht ([am], | am |). Versteht auch klein geschriebenes
// Moll und das deutsche H. Im Fließtext wäre "am" sonst ein Akkord.
export function parseChord(s, loose = false) {
  if (loose) s = s.trim().replace(/^([a-h])(?=[#b♯♭]?m(?!aj))/, c => c.toUpperCase()).replace(/^H(?![#b♯♭])/, 'B').replace(/\/H$/, '/B');
  const m = /^([A-G][#b♯♭]?)([^/]*)(?:\/([A-G][#b♯♭]?)|(\/\d+))?$/.exec(s.trim());
  if (!m) return null;
  const suffix = m[2] + (m[4] || '');
  if (!SUFFIX.test(m[2])) return null;
  return { root: note(m[1]), suffix, bass: m[3] ? note(m[3]) : null };
}

function degree(n, ref) {
  const d = mod(n.l - ref.l, 7), a = centre(pc(n) - pc(ref) - SEMI[d]);
  const odd = Math.abs(a) > 1 || (a === 1 && (d === 2 || d === 6)) || (a === -1 && (d === 0 || d === 3));
  const [dd, aa] = odd ? PLAIN[mod(pc(n) - pc(ref), 12)] : [d, a];
  return { d: dd, a: aa };
}
function fromDegree({ d, a }, ref) {
  const l = (ref.l + d) % 7, semis = pc(ref) + SEMI[d] + a, na = centre(semis - SEMI[l]);
  return Math.abs(na) > 1 ? SIMPLE[mod(semis, 12)] : { l, a: na };
}

// Liefert die Teile eines Akkords: { t: Text, sup: hochgestellt }
// target = Tonartname oder 'nr' für Stufen
export function chordParts(str, from, target) {
  const inner = /^\((.+)\)$/.exec(str.trim())?.[1];
  if (inner && parseChord(inner, true)) return [{ t: '(' }, ...chordParts(inner, from, target), { t: ')' }];
  const c = parseChord(str, true);
  if (!c) return [{ t: str }];
  const k = parseKey(from), t = target === 'nr' ? null : parseKey(target);
  const name = n => {
    if (!k) return noteStr(n);
    const g = degree(n, k.ref);
    return target === 'nr' ? accStr(g.a) + (g.d + 1) : t ? noteStr(fromDegree(g, t.ref)) : noteStr(n);
  };
  const m = /^(m(?!aj|a\d)(?:in)?)?(.*)$/.exec(c.suffix);
  // Hausstil: Moll klein geschrieben (dm, f#m), in Stufen bleibt es 2m
  const root = name(c.root), parts = [{ t: m[1] ? root[0].toLowerCase() + root.slice(1) + 'm' : root }];
  if (m[2]) parts.push({ t: m[2], sup: true });
  if (c.bass) parts.push({ t: '/' + name(c.bass) });
  return parts;
}
export const chordText = (s, from, target) => chordParts(s, from, target).map(p => p.t).join('');
