import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chordText, keyLabel } from './src/music.js';
import { parseChordPro, parseBody, sectionName, setCue, unknownChords } from './src/song.js';
import { songFromPages } from './src/pdf-song.js';
import { layoutSong } from './src/layout.js';
import { wordMeasure } from './src/docx.js';
import { wavInfo, wavBlob, decodeFrames } from './src/wav.js';
import { detectGroups, findMixes, songName, gainsFor, mixDown, peaks, scaleFor } from './src/mix.js';

const m = wordMeasure(JSON.parse(fs.readFileSync(new URL('./src/word-widths.json', import.meta.url))));
const opts = { columns: 'auto', bars: true, maxSize: 12 };

test('Transponieren und Stufen', () => {
  for (const [c, f, t, want] of [
    ['Gm7', 'F', 'D', 'Em7'], ['Bb', 'F', 'E', 'A'], ['C/E', 'C', 'Ab', 'Ab/C'], ['Eb', 'F', 'G', 'F'], ['Fmaj7', 'C', 'Db', 'Gbmaj7'],
    ['A#', 'F', 'G', 'C'], ['C(4)', 'F', 'nr', '5(4)'], ['Gm7', 'F', 'nr', '2m7'], ['Bb/D', 'F', 'nr', '4/6'], ['Eb', 'F', 'nr', 'b7'],
    ['Em', 'Em', 'nr', '6m'], ['A', 'Em', 'Am', 'D'], ['Dsus4/F#', 'G', 'Bb', 'Fsus4/A'], ['Cadd9', 'C', 'D', 'Dadd9'],
  ]) assert.equal(chordText(c, f, t), want, `${c} ${f}->${t}`);
  assert.equal(keyLabel('F'), 'F-Dur'); assert.equal(keyLabel('C#m'), 'C#-Moll');
});

test('Hin- und Rücktransponieren ergibt das Original', () => {
  const ks = ['C', 'D', 'Eb', 'E', 'F', 'G', 'Ab', 'A', 'Bb', 'B'];
  for (const a of ks) for (const b of ks) for (const d of ['1', '2m', '4', '5', '6m']) {
    const c = { 1: 'C', '2m': 'Dm', 4: 'F', 5: 'G', '6m': 'Am' }[d];
    const inA = chordText(c, 'C', a);
    assert.equal(chordText(chordText(inA, a, b), b, a), inA); assert.equal(chordText(inA, a, 'nr'), d);
  }
});

test('ChordPro', () => {
  const s = parseChordPro('{title: Probe}\n{key: [G]}\n{tempo: 72}\n{time: 6/8}\n{comment: Verse 1}\nla [G]la la [C/E]la\n{comment: Zwischenspiel}\n| G | C |\n');
  assert.deepEqual([s.title, s.key, s.tempo, s.time], ['Probe', 'G', '72', '6/8']);
  const b = parseBody(s.body);
  assert.deepEqual(b.map(x => x.name), ['VERS 1', 'INTERLUDE']); assert.equal(b[1].blocks[0].type, 'bars');
  assert.equal(sectionName('Refrain'), 'CHORUS');
});

test('PDF ohne Farbinformation', () => {
  const t = (str, x, y, w, font = 'L', size = 8.4) => ({ str, x, y, w, size, font, color: null });
  const s = songFromPages([{ width: 595, height: 842, items: [
    t('Probe', 40, 47, 60, 'T', 14), t('Key - G | Tempo - 72 | Time - 6/8', 40, 80, 140, 'T', 7.5), t('VERS 1', 40, 117, 27, 'B'),
    t('G', 40, 134, 6, 'B'), t('La ', 40, 144, 12), t('la la', 60, 144, 22), t('C', 60, 134, 6, 'B'), t('2', 66, 130, 4, 'S', 6.5),
    t('CCLI Song # 123456', 250, 500, 80, 'T', 6.8)] }]);
  assert.equal(s.body, '# VERS 1\n[G]La [C2]la la'); assert.equal(s.ccli, '123456');
});

const song = n => ({ title: 'T', key: 'G', body: Array.from({ length: n }, (_, i) => `# VERS ${i + 1}\n` + 'Das ist [G]eine ganz [C]normale Zeile [D]Text\n'.repeat(4)).join('\n') });
test('Layout: kurz = 1 Spalte, mittel = 2 Spalten, sehr lang = mehrere Seiten', () => {
  const a = layoutSong(song(3), 'G', opts, m); assert.deepEqual([a.cols, a.pages.length, a.size], [1, 1, 12]);
  const b = layoutSong(song(9), 'G', opts, m); assert.deepEqual([b.cols, b.pages.length], [2, 1]);
  const c = layoutSong(song(30), 'G', opts, m); assert.ok(c.pages.length > 1);
  const count = l => l.pages.flat(2).filter(r => r.kind === 'head').length;
  assert.deepEqual([count(a), count(b), count(c)], [3, 9, 30]);
});

test('Frei stehender Akkord trennt die Wörter, Silben bleiben zusammen', () => {
  const rows = body => layoutSong({ title: 'T', key: 'F', body }, 'F', opts, m).pages.flat(2);
  assert.deepEqual(rows('la [Gm7]hier,[Bb] Alles um')[0].lyric.map(l => l.text), ['la hier,', 'Alles um']);
  assert.deepEqual(rows('Hal[F]leluja singt')[0].lyric.map(l => l.text), ['Halleluja singt']);
  const r = rows('[Gm7]A[Bbmaj7]ma[C]zing')[0];
  r.chords.reduce((e, c) => { assert.ok(c.x >= e, 'Akkorde überlappen'); return c.x + c.w * 12; }, 0);
});

test('Zwei Spalten werden gleichmäßig und vollständig gefüllt', () => {
  for (const n of [2, 4, 6]) {
    const l = layoutSong(song(n), 'G', { ...opts, columns: '2' }, m);
    assert.deepEqual([l.pages.length, l.pages[0].length], [1, 2]);
    const heads = l.pages[0].map(c => c.filter(r => r.kind === 'head').map(r => r.text));
    assert.deepEqual(heads.map(h => h.length), [n / 2, n / 2]);
    assert.deepEqual(heads.flat(), Array.from({ length: n }, (_, i) => `VERS ${i + 1}`));
  }
});

test('Instrumente am Dateinamen erkennen', () => {
  const t = list => detectGroups(list.map(x => x[0])).forEach((g, i) => assert.equal(g, list[i][1], list[i][0]));
  t([['Click.wav', 'click'], ['Guide.wav', 'guide'], ['Drums.wav', 'drums'], ['Kick In.wav', 'drums'], ['Bass Drum.wav', 'drums'], ['Bass.wav', 'bass'], ['Synth Bass.wav', 'bass'],
    ['AG.wav', 'ag'], ['AG 2.wav', 'ag'], ['Acoustic Guitar.wav', 'ag'], ['Aku.wav', 'ag'], ['EG1.wav', 'eg'], ['Electric Gtr 2.wav', 'eg'], ['LeadGuitar.wav', 'eg'], ['Piano.wav', 'keys'],
    ['Keys_1.wav', 'keys'], ['BGVS.wav', 'vox'], ['Lead Vocal.wav', 'vox'], ['Percussion.wav', 'perc'], ['Loop.wav', 'perc'], ['Pad.wav', 'synth'], ['Strings.wav', 'other'], ['E-Git.wav', 'eg'], ['A-Git.wav', 'ag']]);
  // Liedtitel mit Instrumentenwort darf nicht stören
  t([['Drum Song-120bpm-Bass.wav', 'bass'], ['Drum Song-120bpm-Keys.wav', 'keys'], ['Drum Song-120bpm-Click Track.wav', 'click']]);
});

const stem = async (value, group, level = 0, n = 1000) => { const blob = wavBlob([new Float32Array(n).fill(value)], 44100); return { blob, info: await wavInfo(blob), group, level }; };
test('Mischung: Instrument vorn, Rest abgesenkt, Click eigener Pegel', async () => {
  const s = [await stem(0.5, 'ag'), await stem(0.25, 'drums', 0, 500), await stem(0.1, 'click'), await stem(0.3, 'keys', -30)];
  const g = gainsFor('ag', s, { diff: 20, cue: 0 });
  assert.deepEqual(g.map(x => +x.toFixed(4)), [1, 0.1, 1, 0]);
  let out; await mixDown(s, [g], 0, 1000, ([[L]]) => { out = L; });
  assert.ok(Math.abs(out[10] - 0.625) < 1e-3 && Math.abs(out[900] - 0.6) < 1e-3, 'kürzere Spur läuft mit Stille aus');
  const [p] = await peaks(s, [g], 0, 1000); assert.ok(p * scaleFor(p) < 0.9);
  assert.ok(Math.abs(3 * scaleFor(3) - 10 ** (-1 / 20)) < 1e-9, 'übersteuert nie');
});

test('WAV: 16, 24, 32 Bit und Float, Zusatz-Chunks vor den Daten', async () => {
  for (const [code, bits, put] of [[1, 16, (v, o, x) => v.setInt16(o, x * 32767, true)], [1, 24, (v, o, x) => { const i = Math.round(x * 8388607); v.setUint16(o, i & 0xFFFF, true); v.setInt8(o + 2, i >> 16); }],
    [1, 32, (v, o, x) => v.setInt32(o, x * 2147483647, true)], [3, 32, (v, o, x) => v.setFloat32(o, x, true)]]) {
    const w = bits / 8, v = new DataView(new ArrayBuffer(654 + 4 * w)), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, code, true); v.setUint16(22, 2, true); v.setUint32(24, 48000, true); v.setUint16(32, 2 * w, true); v.setUint16(34, bits, true);
    s(36, 'bext'); v.setUint32(40, 601, true); s(646, 'data'); v.setUint32(650, 4 * w, true);
    [0.5, -0.5, -0.25, 0.25].forEach((x, i) => put(v, 654 + i * w, x));
    const i = await wavInfo(new Blob([v.buffer])); assert.deepEqual([i.frames, i.rate, i.offset], [2, 48000, 654]);
    const d = decodeFrames(v.buffer.slice(654), i);
    assert.deepEqual([...d.L, ...d.R].map(x => +x.toFixed(2)), [0.5, -0.25, -0.5, 0.25], `${bits} Bit`);
  }
});

test('MD-Cues hängen an der Zeile und stehen nur auf dem MD-Blatt', () => {
  const body = '# VERS 1\n[F]Eins [C]zwei\n| F | C |\n\n# CHORUS\nla [Bb]la';
  let b = setCue(setCue(setCue(body, 0, ' Piano {only} '), 2, 'Break'), 4, 'Alle');
  assert.deepEqual(b.split('\n').filter(l => l.includes('{')), ['# VERS 1 {Piano (only)}', '| F | C | {Break}', '# CHORUS {Alle}']);
  const s = parseBody(b);
  assert.deepEqual(s.map(x => [x.name, x.cue, x.line]), [['VERS 1', 'Piano (only)', 0], ['CHORUS', 'Alle', 4]]);
  assert.deepEqual([s[0].blocks[1].type, s[0].blocks[1].cue], ['bars', 'Break']);
  const song = t => ({ key: 'F', body: t });
  assert.deepEqual(layoutSong(song(b), 'F', opts, m), layoutSong(song(body), 'F', opts, m));
  for (const i of [0, 2, 4]) b = setCue(b, i, '');
  assert.equal(b, body);
  // lange Cues direkt untereinander dürfen sich nicht überlappen, kein Text geht verloren
  const long = 'Drums und Bass raus, nur Piano und Gesang, danach langsam steigern bis zum Chorus';
  const rows = layoutSong(song(setCue(setCue(body, 0, long), 1, long)), 'F', { ...opts, columns: '1', cues: true }, m).pages.flat(2);
  assert.equal(rows.flatMap(r => [...r.cueLines, ...(r.extra || [])]).join(' '), `${long} ${long}`);
  // zwei Spalten: gleicher Text, jede Cue-Zeile passt in die schmale Spalte
  const two = layoutSong(song(setCue(setCue(body, 0, long + ' Donaudampfschifffahrtsgesellschaft'), 4, long)), 'F', { ...opts, columns: '2', cues: true }, m);
  const lines = two.pages.flat(2).flatMap(r => [...r.cueLines, ...(r.extra || [])]);
  assert.equal(two.cols, 2); assert.equal(lines.join('').replaceAll(' ', ''), (long + 'Donaudampfschifffahrtsgesellschaft' + long).replaceAll(' ', ''));
  for (const l of lines) assert.ok(m(l, 'head') * two.size <= two.cue.w, l);
  rows.forEach((r, i) => { if (i) assert.ok(r.y >= rows[i - 1].y + rows[i - 1].h + rows[i - 1].pad - 0.01); });
});

test('Fertige Mischungen neben den Einzelspuren werden erkannt', () => {
  const stems = ['AG.wav', 'Bass.wav', 'Click Track.wav', 'Drums (Live).wav', 'EG 1.wav', 'Guide.wav', 'Piano.wav', 'Strings.wav'];
  const mixes = ['AGIT', 'BACKINGTRACK', 'BASS', 'DRUMS', 'EGITS', 'PIANO'].map(n => `Mein Lied_C-Dur_${n}.mp3`);
  const found = n => findMixes(n).map(i => n[i]);
  assert.deepEqual(found([...stems, ...mixes]), mixes);
  assert.deepEqual(found(stems), []);
  assert.deepEqual(found([...stems, 'Lied - Drums (Übe-Track).mp3', 'Lied Mixdown.wav']), ['Lied - Drums (Übe-Track).mp3', 'Lied Mixdown.wav']);
  assert.deepEqual(found(['AG.wav', 'Bass.wav', 'Piano.wav', 'Click.mp3']), []);   // einziger Click, bleibt
  assert.deepEqual(found(['Click.mp3', 'Bass.mp3', 'Piano.mp3']), []);            // Einzelspuren als MP3
  assert.deepEqual(found(mixes.slice(0, 1)), []);
});

test('Ungewohnte Schreibweisen werden transponiert, Unbekanntes gemeldet', () => {
  for (const [c, want] of [['Cma7', 'Dma7'], ['CΔ7', 'DΔ7'], ['am', 'Bm'], ['dm7/G', 'Em7/A'], ['f#m', 'G#m'], ['H', 'C#'], ['Hm7', 'C#m7'], ['G/H', 'A/C#'], ['(C)', '(D)'], ['C*', 'D*'], ['Cmaj7', 'Dmaj7'], ['Cmin7', 'Dm7']]) assert.equal(chordText(c, 'C', 'D'), want, c);
  assert.deepEqual(parseBody('| am | F | dm |')[0].blocks[0].type, 'bars');
  assert.equal(parseBody('am')[0].blocks[0].type, 'pair', 'das Wort am bleibt Text');
  assert.deepEqual(unknownChords('# VERS\n[am]la [Xy]la [N.C.]la [Cma7]\n| C | Qu | F |\n| C . . | F | x2 (leise)\n[C] [/] [%]'), ['Xy', 'Qu']);
});

test('Fertiges Leadsheet wird mit klarer Meldung abgelehnt', () => {
  const t = (str, x, y) => ({ str, x, y, w: 40, size: 12, font: 'L', color: null });
  assert.throws(() => songFromPages([{ width: 595, height: 842, items: [t('C-Dur', 40, 40), t('Takt', 400, 40), t('4/4', 450, 40), t('Probe', 200, 45), t('Tempo', 400, 55), t('64 Bpm', 450, 55), t('VERS 1', 40, 90)] }]), /fertiges Leadsheet/);
});

test('Deutsche Instrumentennamen, Mac-Umlaute und Liedname aus dem Pfad', () => {
  const g = ['A-Gitarre', 'Akustikgitarre', 'Aco Gtr', 'Westerngitarre', 'AGits', 'E-Gitarre', 'EGITS', 'Hammond', 'Nord', 'Gitarre 2', 'Backing Vox'];
  assert.deepEqual(detectGroups(g.map(x => x + '.wav')), ['ag', 'ag', 'ag', 'ag', 'ag', 'eg', 'eg', 'keys', 'keys', 'eg', 'vox']);
  const n = ['Lied - Drums (Übe-Track).mp3', 'Drums.mp3', 'Bass.mp3', 'Click.mp3'];
  assert.deepEqual([findMixes(n), findMixes(n.map(x => x.normalize('NFD')))], [[0], [0]]);
  const p = d => ['AG', 'Bass'].map(f => `${d}/${f}.wav`);
  assert.equal(songName(p('C-Dur/Mein Lied_C-Dur/Audio Files'), 'C-Dur'), 'Mein Lied C-Dur');
  assert.equal(songName(['Alles tanzt/Drums/Kick.wav', 'Alles tanzt/Gitarren/AG.wav'], 'Alles tanzt'), 'Alles tanzt');
  assert.equal(songName(p('C-Dur'), 'C-Dur'), 'C-Dur'); assert.equal(songName(['AG.wav'], ''), 'Lied');
});
