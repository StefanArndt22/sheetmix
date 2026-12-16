import JSZip from 'jszip';
import widths from './word-widths.json';
import template from 'template';
import { MAJOR_KEYS, MINOR_KEYS, parseKey, keyLabel } from './music.js';
import { parseBody, parseChordPro, setCue, toggleBar, unknownChords } from './song.js';
import { layoutSong } from './layout.js';
import { renderPages } from './render.js';
import { buildDocx, wordMeasure } from './docx.js';
import { readPdf } from './pdf-read.js';
import { songFromPages } from './pdf-song.js';
import { download } from './util.js';
import { initTracks, loadStems, filesFromDrop } from './tracks.js';

const $ = id => document.getElementById(id);
const STORE = 'sheetmaker.songs';
const FIELDS = ['title', 'key', 'time', 'tempo', 'body'];
let songs = load(), song = null, timer = null;

function load() { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } }
// Schreibt nur das eine Lied s (und entfernt gone). Alles andere kommt frisch aus dem Speicher,
// damit ein zweites offenes Fenster seine Änderungen behält
function save(s = song, gone = null) {
  clearTimeout(timer); timer = null;
  const put = list => {
    const all = list.filter(x => x.id !== gone), i = all.findIndex(x => x.id === s?.id);
    if (s) { if (i < 0) all.unshift(s); else all[i] = s; }
    return all;
  };
  try {
    const all = put(JSON.parse(localStorage.getItem(STORE)) || []);
    localStorage.setItem(STORE, JSON.stringify(all)); songs = all;
  } catch { songs = put(songs); say('Speichern im Browser ist nicht möglich. Bitte das Lied gleich exportieren.', true); }
}
const say = (t, err) => { $('msg').textContent = t; $('msg').className = err ? 'err' : ''; };

// Textbreite mit der im Browser wirklich verwendeten Schrift
const ctx = document.createElement('canvas').getContext('2d');
ctx.fontKerning = 'none';
const FONT = { lyric: '100px Aptos, "Public Sans", Calibri, Carlito, sans-serif', head: 'bold 100px Aptos, "Public Sans", Calibri, Carlito, sans-serif', chord: 'bold 100px Calibri, Carlito, sans-serif' };
const cache = new Map();
function measure(text, kind) {
  const k = kind + text;
  if (!cache.has(k)) { ctx.font = FONT[kind]; cache.set(k, ctx.measureText(text).width / 100); }
  return cache.get(k);
}

const targets = () => [...song.keys.map(k => ({ id: k, label: keyLabel(k) })), { id: 'nr', label: 'NUMBERS' }];
const fileName = t => `${song.title || 'Lied'} - ${t.id === 'nr' ? 'NUMBERS' : t.id}`.replace(/[\\/:*?"<>|]/g, ' ');

async function importFile(f) {
  if (!f) return;
  say(`${f.name} wird gelesen …`);
  try {
    if (!/\.(pdf|cho|pro|chopro|crd|txt)$/i.test(f.name)) throw new Error('Dieses Format kann die App nicht lesen. Bitte das Akkord-PDF aus SongSelect oder eine ChordPro-Datei nehmen.');
    const s = /\.pdf$/i.test(f.name) ? songFromPages(await readPdf(new Uint8Array(await f.arrayBuffer()))) : parseChordPro(await f.text());
    if (!s.body) throw new Error('In der Datei wurde kein Lied gefunden.');
    const old = songs.find(x => (s.ccli && x.ccli === s.ccli) || (!s.ccli && x.title === s.title));
    if (old && !confirm(`„${old.title}“ ist schon gespeichert. Mit der neuen Datei ersetzen? Deine Änderungen und MD-Cues dazu gehen verloren.`)) { open(old); say('Gespeicherte Fassung geöffnet.'); return; }
    const k = parseKey(s.key);
    if (k) s.key = k.name;
    Object.assign(s, { id: crypto.randomUUID?.() ?? String(Date.now()), keys: old?.keys ?? (k ? [k.name] : []), columns: '2', maxSize: 12, bars: true });
    save(s, old?.id); open(s);
    say(k ? `„${s.title}“ eingelesen.` : 'Eingelesen, aber ohne Tonart. Bitte die Original-Tonart eintragen.', !k);
  } catch (e) { console.error(e); say(/PDF|Password/.test(e.name) ? 'Dieses PDF ist beschädigt oder geschützt und kann nicht gelesen werden.' : e.message, true); }
}

function open(s) {
  song = s;
  $('edit').hidden = $('mdedit').hidden = !s;
  list();
  if (!s) { $('preview').innerHTML = $('md').innerHTML = '<p class="empty">Noch kein Lied geladen.</p>'; return; }
  for (const f of FIELDS) $(f).value = s[f];
  $('columns').value = +s.columns === 1 ? '1' : '2'; $('maxSize').value = s.maxSize; $('bars').checked = s.bars;
  keys(); draw();
}
function list() {
  $('lib').hidden = !songs.length;
  $('songs').replaceChildren(...songs.map(s => new Option(s.title || 'Ohne Titel', s.id, false, s === song)));
}

function keys() {
  const k = parseKey(song.key), all = [...(k?.minor ? MINOR_KEYS : MAJOR_KEYS)];
  if (k && !all.includes(k.name)) all.push(k.name);
  $('keys').replaceChildren(...all.map(n => {
    const l = document.createElement('label'), c = document.createElement('input');
    c.type = 'checkbox'; c.checked = song.keys.includes(n);
    c.onchange = () => { song.keys = all.filter(x => (x === n ? c.checked : song.keys.includes(x))); save(); draw(); };
    l.append(c, n); if (k?.name === n) l.className = 'orig';
    return l;
  }));
}

function draw() {
  drawMd();
  const names = [...new Set(parseBody(song.body).map(s => s.name).filter(Boolean))];
  $('chips').replaceChildren(...[...names, ...['INTRO', 'INTERLUDE', 'OUTRO'].filter(n => !names.includes(n))].map(n => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.onclick = () => insert(n); return b;
  }));
  const odd = unknownChords(song.body);
  $('unknown').hidden = !odd.length;
  $('unknown').textContent = `Nicht als Akkord erkannt und deshalb nicht umgerechnet: ${odd.join(', ')}. Bitte unter „Lied bearbeiten“ prüfen.`;
  const ts = targets();
  $('pdf').textContent = `Alle als PDF (${ts.length} Blätter)`;
  $('docx').textContent = `Alle als Word (${ts.length})`;
  $('preview').replaceChildren(...ts.map((t, i) => {
    const lay = layoutSong(song, t.id, song, measure), el = document.createElement('div');
    el.className = 'sheet' + (i === ts.length - 1 ? ' last' : '');
    el.innerHTML = `<div class="bar"><h2></h2><span class="info"></span><button data-a="cols"></button><button data-a="pdf">PDF</button><button data-a="docx">Word</button></div>${renderPages(song, t.label, lay)}`;
    el.querySelector('h2').textContent = t.label;
    const info = el.querySelector('.info'), many = lay.pages.length > 1;
    info.textContent = `Blatt ${i + 1} von ${ts.length} · ` + (many ? `passt nicht auf eine Seite (${lay.pages.length} Seiten)` : `${lay.cols === 1 ? '1 Spalte' : '2 Spalten'}, Schrift ${String(lay.size).replace('.', ',')} pt`);
    info.classList.toggle('warn', many);
    const cols = el.querySelector('[data-a=cols]'), other = lay.cols === 1 ? '2' : '1';
    cols.textContent = other === '2' ? 'In 2 Spalten aufteilen' : 'In 1 Spalte setzen';
    cols.onclick = () => setColumns(other);
    el.querySelector('[data-a=pdf]').onclick = () => print(el, fileName(t));
    el.querySelector('[data-a=docx]').onclick = () => word([t]);
    return el;
  }));
}

// Blatt für den MD: Text in einer oder zwei Spalten, rechts daneben jeweils die Cues
const mdTarget = () => { const ts = targets(); return ts.find(t => t.id === song.mdKey) || ts[0]; };
const mdLayout = m => layoutSong(song, mdTarget().id, { ...song, columns: song.mdColumns || '1', cues: true }, m);
const mdName = () => `${song.title || 'Lied'} - MD Cues`.replace(/[\\/:*?"<>|]/g, ' ');
function drawMd() {
  const t = mdTarget(), lay = mdLayout(measure), many = lay.pages.length > 1;
  $('mdkey').replaceChildren(...targets().map(x => new Option(x.label, x.id, false, x.id === t.id)));
  $('md').innerHTML = `<div class="sheet last">${renderPages(song, t.label, lay, 'MD Cues')}</div>`;
  $('mdcols').textContent = lay.cols === 1 ? 'In 2 Spalten aufteilen' : 'In 1 Spalte setzen';
  $('mdinfo').textContent = many ? `Passt nicht auf eine Seite (${lay.pages.length} Seiten)` : `${lay.cols === 1 ? '1 Spalte' : '2 Spalten'}, Schrift ${String(lay.size).replace('.', ',')} pt`;
  $('mdinfo').classList.toggle('warn', many);
}
$('mdcols').onclick = () => { song.mdColumns = song.mdColumns === '2' ? '1' : '2'; save(); drawMd(); };
const slots = () => [...$('md').querySelectorAll('.slot')];
const grow = el => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; };
let cueChanged = false;
$('md').addEventListener('input', e => {
  song.body = $('body').value = setCue(song.body, +e.target.dataset.line, e.target.value);
  cueChanged = true; save();
  if (e.target.scrollHeight > e.target.clientHeight) grow(e.target);
});
$('md').addEventListener('keydown', e => {
  if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
  e.preventDefault();
  const all = slots(), next = all[all.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
  if (e.key === 'Enter' && next) { next.focus(); next.select(); } else e.target.blur();
});
// Neu setzen, sobald ein Feld verlassen wird; das neu gewählte Feld behält den Fokus
$('md').addEventListener('focusout', () => setTimeout(() => {
  if (!cueChanged) return;
  cueChanged = false;
  const line = document.activeElement?.dataset?.line;
  draw();
  const el = line && slots().find(x => x.dataset.line === line);
  if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); }
}));
$('mdkey').onchange = e => { song.mdKey = e.target.value; save(); drawMd(); };
$('mdpdf').onclick = () => { drawMd(); printAs(mdName()); };
$('mddocx').onclick = async () => {
  try { download(await buildDocx(template, song, mdTarget().label, mdLayout(wordMeasure(widths)), 'MD Cues'), mdName() + '.docx'); }
  catch (e) { console.error(e); say('Die Word-Datei konnte nicht erstellt werden: ' + e.message, true); }
};

// Klick auf einen Akkord im Blatt: roten Strich davor weg- oder wieder hinsetzen
$('preview').addEventListener('click', e => {
  const at = song?.bars && e.target.closest('.c[data-at]')?.dataset.at;
  if (!at) return;
  song.body = $('body').value = toggleBar(song.body, ...at.split(':').map(Number));
  save(); draw();
});

function setColumns(v) { song.columns = $('columns').value = v; save(); draw(); }

function insert(name) {
  const ta = $('body'), v = ta.value;
  // an der nächsten Zeilengrenze einfügen, nie mitten im Text
  let p = ta.selectionStart;
  if (p > 0 && v[p - 1] !== '\n') { p = v.indexOf('\n', p); if (p < 0) p = v.length; }
  const before = v.slice(0, p).trimEnd(), after = v.slice(p).trimStart();
  const head = (before ? before + '\n\n' : '') + '# ' + name;
  ta.value = song.body = head + (after ? '\n\n' + after : '\n');
  ta.focus(); ta.setSelectionRange(head.length, head.length);
  save(); draw();
}

// PDF über den Druckdialog des Browsers; der Seitentitel wird zum Dateinamen
function print(only, name) {
  const els = [...$('preview').querySelectorAll('.sheet')];
  els.forEach(e => { e.classList.toggle('skip', !!only && e !== only); if (only) e.classList.toggle('last', e === only); });
  printAs(name, () => els.forEach((e, i) => { e.classList.remove('skip'); e.classList.toggle('last', i === els.length - 1); }));
}
function printAs(name, after) {
  const title = document.title;
  document.title = name;
  window.addEventListener('afterprint', () => { document.title = title; after?.(); }, { once: true });
  window.print();
}

async function word(ts) {
  try {
    const m = wordMeasure(widths), files = [];
    for (const t of ts) files.push([fileName(t) + '.docx', await buildDocx(template, song, t.label, layoutSong(song, t.id, song, m))]);
    if (files.length === 1) return download(files[0][1], files[0][0]);
    const zip = new JSZip();
    for (const [n, d] of files) zip.file(n, d);
    download(await zip.generateAsync({ type: 'uint8array' }), `${fileName({ id: 'Word' })}.zip`);
  } catch (e) { console.error(e); say('Die Word-Datei konnte nicht erstellt werden: ' + e.message, true); }
}

for (const f of FIELDS) $(f).oninput = () => {
  if (f === 'key') {
    const k = parseKey($(f).value);
    if (!k) return say('Diese Tonart kenne ich nicht. Beispiele: F, Bb, F#m', true);
    const was = song.key; say('');
    song.key = k.name;
    song.keys = song.keys.filter(x => x !== was && x.endsWith('m') === k.minor);
    if (!song.keys.includes(k.name)) song.keys.push(k.name);
    keys();
  } else song[f] = $(f).value;
  clearTimeout(timer); timer = setTimeout(() => { save(); draw(); if (f === 'title') list(); }, 200);
};
$('columns').onchange = e => setColumns(e.target.value);
$('maxSize').onchange = e => { song.maxSize = +e.target.value; save(); draw(); };
$('bars').onchange = e => { song.bars = e.target.checked; save(); draw(); };
$('songs').onchange = e => { say(''); open(songs.find(s => s.id === e.target.value)); };
$('del').onclick = () => { if (confirm(`„${song.title}“ aus der App löschen?`)) { save(null, song.id); say(''); open(songs[0] || null); } };
// Änderungen aus einem anderen Fenster übernehmen
addEventListener('storage', e => {
  if (e.key !== STORE && e.key !== null) return;
  songs = load();
  const now = songs.find(s => s.id === song?.id);
  if (now && JSON.stringify(now) === JSON.stringify(song)) { song = now; list(); } else open(now || songs[0] || null);
});
// Beim Schließen direkt nach dem Tippen nichts verlieren
addEventListener('pagehide', () => { if (timer) save(); });
$('pdf').onclick = () => print(null, song.title || 'Lied');
$('docx').onclick = () => word(targets());
$('file').onchange = e => { importFile(e.target.files[0]); e.target.value = ''; };
const MODE = 'sheetmaker.mode', tabs = document.querySelectorAll('nav button');
function mode(m) {
  document.body.dataset.mode = m;
  for (const b of tabs) b.setAttribute('aria-pressed', b.dataset.m === m);
  try { localStorage.setItem(MODE, m); } catch { /* ohne Speicher startet die App bei den Sheets */ }
}
for (const b of tabs) b.onclick = () => mode(b.dataset.m);
let last = null;
try { last = localStorage.getItem(MODE); } catch { /* siehe oben */ }
mode(['tracks', 'md'].includes(last) ? last : 'sheets');

// Hell oder dunkel; den Startwert setzt das Skript im Kopf der Seite
const root = document.documentElement;
const themeLabel = () => { $('theme').title = $('theme').ariaLabel = root.dataset.theme === 'dark' ? 'Helle Ansicht' : 'Dunkle Ansicht'; };
$('theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('sheetmaker.theme', root.dataset.theme); } catch { /* gilt dann nur bis zum Schließen */ }
};
new MutationObserver(themeLabel).observe(root, { attributeFilter: ['data-theme'] });
themeLabel();

const over = on => document.querySelectorAll('.drop').forEach(d => d.classList.toggle('over', on));
addEventListener('dragover', e => { e.preventDefault(); over(true); });
addEventListener('dragleave', e => { if (!e.relatedTarget) over(false); });
addEventListener('drop', async e => {
  e.preventDefault(); over(false);
  if (document.body.dataset.mode !== 'tracks') { importFile(e.dataTransfer.files[0]); return; }
  const { files, folder } = await filesFromDrop(e.dataTransfer);
  loadStems(files, folder);
});
initTracks();

// Blatt verkleinern, wenn das Fenster schmaler ist. Gilt nur am Bildschirm, nicht im Druck
const fit = new ResizeObserver(es => { for (const { target: t } of es) if (t.clientWidth) t.style.setProperty('--fit', Math.min(1, (t.clientWidth - 48) / 794).toFixed(3)); });
fit.observe($('preview')); fit.observe($('md'));

open(songs[0] || null);
// Eingebettete Schrift erst laden, dann neu messen
Promise.all(['12px Carlito', 'bold 12px Carlito', '12px "Public Sans"', 'bold 12px "Public Sans"'].map(f => document.fonts.load(f))).catch(() => {}).then(() => { cache.clear(); if (song) draw(); });
