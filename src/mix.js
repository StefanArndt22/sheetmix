// Mischlogik: Instrumente erkennen, Lautstärken berechnen, Spuren summieren.
import { readFrames } from './wav.js';

// player: bekommt standardmäßig einen eigenen Übe-Track. cue: Click und Ansagen
export const GROUPS = [
  { id: 'drums', name: 'Drums', player: true }, { id: 'bass', name: 'Bass', player: true }, { id: 'piano', name: 'Piano', player: true }, { id: 'keys', name: 'Keys', player: true },
  { id: 'ag', name: 'Akustikgitarre', player: true }, { id: 'eg', name: 'E-Gitarre', player: true }, { id: 'vox', name: 'Vocals', player: true },
  { id: 'perc', name: 'Percussion/Loops' }, { id: 'synth', name: 'Synth/Pads' }, { id: 'other', name: 'Sonstiges' },
  { id: 'click', name: 'Click', cue: true }, { id: 'guide', name: 'Guide/Cues', cue: true },
];
export const groupOf = id => GROUPS.find(g => g.id === id);

const RULES = [
  ['click', /\b(click|klick|clk|metronom\w*|metro)\b/],
  ['guide', /\b(guides?|cues?|count ?(in|off)?|ansagen?|talkback|voice ?over)\b/],
  ['drums', /\b(bass ?drum|kick\w*|bd|snare\w*|sn|toms?|hi ?hats?|hats?|hh|overheads?|oh|cymbals?|drums?|drum ?kit|schlagzeug)\b/],
  ['perc', /\b(perc\w*|shakers?|tamb\w*|claps?|loops?|cajon|conga\w*|beats?)\b/],
  ['bass', /\b(bass|sub ?bass|synth ?bass|bs|bassgitarre|e ?bass)\b/],
  ['ag', /\b(ag|a ?g(tr|it|tar|itarre)s?|aku\w*|acou?s\w*|ac(o|c)? ?g(tr|uitar)?|acg|western\w*)\b/],
  ['vox', /\b(vox|voc(al)?s?|bgvs?|bvs?|choir|chor|lead ?v\w*|gesang|stimmen?|alto?|tenor|sopran\w*|harmony|harmonies|singer)\b/],
  ['keys', /\b(e ?piano|el\w* ?piano|ep|rhodes|wurli\w*)\b/],   // E-Piano spielt der Keyboarder
  ['piano', /\b(pianos?|pno|klavier|fl(ü|ue)gel|grand|upright)\b/],
  ['keys', /\b(keys?|keyboards?|organ|orgel|hammond|nord)\b/],
  ['eg', /\b(eg|e ?g(tr|it|tar)s?|elec\w*|el ?g(tr|uitar)?|gtrs?|guitars?|gitarren?|lead ?g\w*|rhythm ?g\w*)\b/],
  ['synth', /\b(synths?|pads?|arps?|lead|ambient|atmos?|drone|swells?)\b/],
];
const words = s => s.normalize('NFC').replace(/\.[^.]+$/, '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();

// Wörter, die in allen Dateinamen stehen (Liedtitel, Tonart), dürfen die Erkennung nicht stören
export function detectGroups(names) {
  const w = names.map(n => words(n).split(' '));
  const common = names.length > 2 ? new Set(w[0].filter(x => w.every(a => a.includes(x)))) : new Set();
  return w.map(a => {
    const s = a.filter(x => !common.has(x)).join(' ');
    return (RULES.find(([, re]) => re.test(s)) || ['other'])[0];
  });
}

// Fertige Mischungen, die neben den Einzelspuren im Ordner liegen (Backing-Track, alte Übe-Tracks).
// Sie enthalten Click und Band schon und würden alles doppelt erklingen lassen. Liefert ihre Positionen.
export function findMixes(names) {
  // Ein alter Piano-Mix kann auch neben einer Spur namens Keys liegen, hier zählen beide als dasselbe
  const groups = detectGroups(names).map(g => (g === 'piano' ? 'keys' : g)), wav = names.map(n => /\.wave?$/i.test(n)), many = wav.filter(Boolean).length > 2;
  const mix = names.map((n, i) => {
    const w = words(n);
    if (/(?<!\p{L})übe ?tracks?(?!\p{L})/u.test(w)) return true;
    if (groups[i] === 'other' && /\b(backing ?tracks?|playback|mix|mixdown|master|bounce)\b/.test(w)) return true;
    // MP3 neben WAV-Einzelspuren: Mischung, außer das Instrument gibt es sonst nicht
    return many && !wav[i] && (groups[i] === 'other' || groups.some((g, k) => wav[k] && g === groups[i]));
  });
  return mix.filter(m => !m).length > 1 ? names.map((_, i) => i).filter(i => mix[i]) : [];
}

// Liedname aus dem Ordnerpfad der Spuren. "C-Dur" oder "Audio Files" sagen nichts über das Lied
const DULL = /^([a-h](is|es|s|b|#)?[\s_-]*(dur|moll|m|major|minor)?|audio ?files?|stems?|spuren|einzelspuren|(multi)?tracks?|wavs?|audio|bounces?)$/i;
export function songName(paths, folder) {
  const dirs = paths.map(p => p.split('/').filter(Boolean).slice(0, -1));
  const same = (dirs[0] || []).filter((d, i) => dirs.every(x => x.slice(0, i + 1).join('/') === dirs[0].slice(0, i + 1).join('/')));
  return (same.reverse().find(d => !DULL.test(d.trim())) || folder || 'Lied').normalize('NFC').replace(/_+/g, ' ').trim();
}

const lin = db => 10 ** (db / 20);
export const MUTE = -30;
// Backing-Track: die ganze Band gleich laut, nur Click und Guide nach eigenem Regler
export const FULL = { id: 'full', name: 'Backing-Track' };
// Das Übe-Instrument bleibt auf 0 dB, der Rest wird um "diff" abgesenkt
export const gainsFor = (target, stems, { diff, cue }) => stems.map(s => {
  const g = groupOf(s.group);
  if (s.level <= MUTE || (g.cue && cue <= MUTE)) return 0;
  return lin(s.level + (g.cue ? cue : s.group === target || target === FULL.id ? 0 : -diff));
});

const BLOCK = 1152 * 200;
// Ruft onBlock mit den fertig gemischten Summen je Mix auf. gains[mix][spur]
export async function mixDown(stems, gains, from, to, onBlock) {
  for (let pos = from; pos < to; pos += BLOCK) {
    const n = Math.min(BLOCK, to - pos), sums = gains.map(() => [new Float32Array(n), new Float32Array(n)]);
    for (const [k, s] of stems.entries()) {
      if (gains.every(g => !g[k])) continue;
      const b = await readFrames(s, pos, n);
      if (!b) continue;
      gains.forEach((g, m) => {
        const f = g[k], [L, R] = sums[m];
        if (f) for (let i = 0; i < b.n; i++) { L[i] += b.L[i] * f; R[i] += b.R[i] * f; }
      });
    }
    await onBlock(sums, pos + n);
  }
}

export async function peaks(stems, gains, from, to, progress) {
  const top = gains.map(() => 0);
  await mixDown(stems, gains, from, to, (sums, pos) => {
    sums.forEach((c, m) => { for (const ch of c) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > top[m]) top[m] = a; } });
    progress?.((pos - from) / (to - from));
  });
  return top;
}
// Auf -1 dB aussteuern: nie übersteuern, leise Mischungen um höchstens 12 dB anheben
export const scaleFor = peak => (peak ? Math.min(lin(-1) / peak, 4) : 1);
