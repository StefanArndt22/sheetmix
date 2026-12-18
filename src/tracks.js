// Reiter "Übe-Tracks": Spuren einlesen, Lautstärken einstellen, je Instrument eine MP3 bauen.
import JSZip from 'jszip';
import workerCode from 'worker';
import { wavInfo, wavBlob } from './wav.js';
import { GROUPS, FULL, MUTE, groupOf, detectGroups, findMixes, songName, gainsFor, scaleFor } from './mix.js';
import { download } from './util.js';

const $ = id => document.getElementById(id);
const AUDIO = /\.(wav|wave|mp3|m4a|aac|ogg|flac)$/i;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const say = (t, err) => { $('tmsg').textContent = t; $('tmsg').className = err ? 'err' : ''; };
const clean = s => s.replace(/[\\/:*?"<>|]/g, ' ').trim();

let stems = [], rate = 44100, chosen = new Set(), results = [], running = null, loading = 0;
const workerUrl = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
const frames = () => Math.max(0, ...stems.map(s => s.info.frames));
const levels = () => ({ diff: +$('diff').value, cue: +$('cue').value });
const forWorker = () => stems.map(({ blob, info }) => ({ blob, info }));

function job(data, progress, alive = []) {
  const w = new Worker(workerUrl);
  alive.push(w);
  return new Promise((ok, fail) => {
    w.onmessage = ({ data: m }) => {
      if (m.progress !== undefined) return progress?.(m.progress);
      w.terminate();
      if (m.error) fail(new Error(m.error)); else ok(m.done);
    };
    w.onerror = e => { w.terminate(); fail(new Error(e.message || 'Fehler beim Mischen')); };
    w.postMessage(data);
  });
}

// Ordner und Dateien aus Drag & Drop einsammeln
export async function filesFromDrop(dt) {
  const entries = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), out = [];
  if (!entries.length) return { files: [...dt.files], folder: '' };
  const walk = async e => {
    if (e.isFile) { out.push(Object.assign(await new Promise((ok, no) => e.file(ok, no)), { path: e.fullPath })); return; }
    const r = e.createReader();
    for (;;) {
      const part = await new Promise((ok, no) => r.readEntries(ok, no));
      if (!part.length) break;
      for (const x of part) await walk(x);
    }
  };
  for (const e of entries) await walk(e);
  return { files: out, folder: entries.length === 1 && entries[0].isDirectory ? entries[0].name : '' };
}

export async function loadStems(all, folder, withMixes = false) {
  // "._name.wav" sind unsichtbare Mac-Begleitdateien ohne Ton
  let files = all.filter(f => AUDIO.test(f.name) && !f.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  if (!files.length) return say(all.some(f => /\.zip$/i.test(f.name)) ? 'Bitte die ZIP-Datei erst entpacken und dann den Ordner hierher ziehen.' : 'Keine Audiodateien gefunden (WAV, MP3, M4A, FLAC).', true);
  const out = withMixes ? [] : findMixes(files.map(f => f.name)).map(i => files[i]);
  files = files.filter(f => !out.includes(f));
  $('skipped').hidden = !out.length;
  $('skippednames').textContent = out.map(f => f.name).join(', ');
  $('useall').onclick = () => loadStems(all, folder, true);
  stop();
  const turn = ++loading;
  clearResults(); stems = []; draw();
  const infos = [], bad = [], count = {};
  for (const f of files) infos.push(await wavInfo(f).catch(() => null));
  for (const i of infos) if (i && (i.rate === 44100 || i.rate === 48000)) count[i.rate] = (count[i.rate] || 0) + 1;
  const target = +(Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || 44100);
  const groups = detectGroups(files.map(f => f.name)), next = [];
  for (const [k, f] of files.entries()) {
    say(`Spur ${k + 1} von ${files.length} wird gelesen …`);
    let blob = f, info = infos[k];
    if (!info || info.rate !== target) {
      // Andere Formate und Abtastraten wandelt der Browser um
      try {
        const buf = await new OfflineAudioContext(2, 1, target).decodeAudioData(await f.arrayBuffer());
        blob = wavBlob(Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c)), target);
        info = await wavInfo(blob);
      } catch { bad.push(f.name); continue; }
    }
    if (turn !== loading) return;
    next.push({ name: f.name, blob, info, group: groups[k], level: 0 });
  }
  if (turn !== loading) return;
  stems = next; rate = target;
  $('tsong').value = songName(files.map(f => f.webkitRelativePath || f.path || f.name), folder);
  chosen = new Set([...GROUPS.filter(g => g.player && stems.some(s => s.group === g.id)).map(g => g.id), FULL.id]);
  const t = Math.round(frames() / rate), one = stems.length === 1, clicks = stems.filter(s => s.group === 'click').length;
  say(bad.length ? `Nicht lesbar und übersprungen: ${bad.join(', ')}`
    : `${stems.length} ${one ? 'Spur' : 'Spuren'} geladen, ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} Minuten.${one ? ' Für Übe-Tracks werden Einzelspuren gebraucht, eine fertige Mischung lässt sich nicht trennen.' : ''}${clicks > 1 ? ` Achtung: ${clicks} Click-Spuren gefunden. Bitte nur den Ordner einer Tonart laden oder die überzähligen stumm stellen.` : ''}`, bad.length > 0 || one || clicks > 1);
  draw();
}

const dB = v => (v <= MUTE ? 'stumm' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} dB`);

function draw() {
  $('tedit').hidden = !stems.length;
  $('tempty').hidden = !!stems.length;
  $('tmain').hidden = !stems.length;
  if (!stems.length) return;
  $('stems').replaceChildren(...stems.map(s => {
    const sel = el('select', { ariaLabel: `Instrument für ${s.name}` }, ...GROUPS.map(g => new Option(g.name, g.id, false, g.id === s.group)));
    sel.onchange = () => {
      const had = new Set(stems.map(x => x.group));
      s.group = sel.value;
      if (groupOf(s.group).player && !had.has(s.group)) chosen.add(s.group);
      changed(); choices();
    };
    const out = el('output', { textContent: dB(s.level) });
    const vol = el('input', { type: 'range', min: MUTE, max: 12, step: 1, value: s.level, ariaLabel: `Lautstärke ${s.name}` });
    vol.oninput = () => { s.level = +vol.value; out.textContent = dB(s.level); changed(); };
    return el('tr', {}, el('td', { textContent: s.name.replace(/\.[^.]+$/, ''), className: 'n', title: s.name }), el('td', {}, sel), el('td', {}, vol), el('td', {}, out));
  }));
  choices();
}

function choices() {
  const present = [...GROUPS.filter(g => !g.cue && stems.some(s => s.group === g.id)), FULL];
  chosen = new Set([...chosen].filter(id => present.some(g => g.id === id)));
  $('targets').replaceChildren(...present.map(g => {
    const c = el('input', { type: 'checkbox', checked: chosen.has(g.id) });
    c.onchange = () => { if (c.checked) chosen.add(g.id); else chosen.delete(g.id); count(); };
    const b = el('button', { type: 'button', textContent: 'Probe', title: '20 Sekunden anhören' });
    b.onclick = () => sample(g, b);
    const name = g === FULL ? [g.name, el('small', { textContent: 'alle Spuren gleich laut' })] : [g.name];
    return el('div', { className: g === FULL ? 'target full' : 'target' }, el('label', { className: 'check' }, c, ...name), b);
  }));
  count();
}

function count() {
  $('diffv').textContent = `${$('diff').value} dB`;
  $('cuev').textContent = dB(+$('cue').value);
  const n = chosen.size - chosen.has(FULL.id), what = [n && `${n} Übe-${n === 1 ? 'Track' : 'Tracks'}`, chosen.has(FULL.id) && FULL.name].filter(Boolean).join(' und ');
  $('build').textContent = running ? 'Abbrechen' : `${what || 'Nichts'} erstellen`;
  $('build').disabled = !running && !chosen.size;
}

// Fertige MP3s gehören zu alten Einstellungen, sobald etwas geändert wird
function changed() { stopSample(); if (results.length || running) $('stale').hidden = false; }

const player = new Audio();
let sampling = null;
function stopSample() { sampling?.(); sampling = null; player.pause(); }

const pauseResults = except => $('results').querySelectorAll('audio').forEach(a => { if (a !== except) a.pause(); });

async function sample(g, b) {
  const again = sampling?.button === b;
  stopSample(); pauseResults();
  if (again) return;
  const alive = [], mine = () => { alive.forEach(w => w.terminate()); b.textContent = 'Probe'; b.classList.remove('on'); };
  mine.button = b; sampling = mine;
  b.textContent = '…'; b.classList.add('on');
  try {
    // Ab 40 % des Liedes, dort spielt meist die ganze Band
    const len = frames(), from = Math.floor(len * 0.4), to = Math.min(len, from + 20 * rate);
    const mp3 = await job({ type: 'encode', stems: forWorker(), gains: gainsFor(g.id, stems, levels()), from, to, rate, title: 'Probe', album: '' }, null, alive);
    if (sampling !== mine) return;
    URL.revokeObjectURL(player.src);
    player.src = URL.createObjectURL(mp3);
    player.onended = stopSample;
    b.textContent = 'Stopp';
    await player.play();
  } catch (e) { if (sampling === mine) { stopSample(); say(e.message, true); } }
}

function stop() { stopSample(); if (running) { running.alive.forEach(w => w.terminate()); running = null; count(); } }
function clearResults() {
  results.forEach(r => URL.revokeObjectURL(r.url));
  results = [];
  $('results').replaceChildren(); $('stale').hidden = true; $('zip').hidden = true;
}

async function build() {
  if (running) { stop(); clearResults(); say('Abgebrochen.'); return; }
  stopSample(); clearResults();
  const run = running = { alive: [] }, song = clean($('tsong').value) || 'Lied', list = [...GROUPS, FULL].filter(g => chosen.has(g.id));
  count();
  const rows = list.map(g => {
    const bar = el('progress', { max: 1, value: 0 }), row = el('div', { className: 'result' }, el('strong', { textContent: g.name }), bar);
    $('results').append(row);
    return { bar, row };
  });
  const w = forWorker(), end = frames(), gains = list.map(g => gainsFor(g.id, stems, levels()));
  try {
    say('Pegel werden gemessen …');
    const top = await job({ type: 'peaks', stems: w, gains, from: 0, to: end }, p => { for (const r of rows) r.bar.value = p * 0.1; }, run.alive);
    say('Übe-Tracks werden erstellt …');
    let next = 0;
    const lane = async () => {
      while (next < list.length && running === run) {
        const i = next++, g = list[i], name = `${song} - ${g.name}${g === FULL ? '' : ' (Übe-Track)'}.mp3`;
        const blob = await job({ type: 'encode', stems: w, gains: gains[i], from: 0, to: end, rate, scale: scaleFor(top[i]), title: `${song} - ${g.name}`, album: `${song} (Übe-Tracks)` },
          p => { rows[i].bar.value = 0.1 + p * 0.9; }, run.alive);
        if (running !== run) return;
        const r = results[i] = { name, blob, url: URL.createObjectURL(blob) };
        const dl = el('button', { type: 'button', textContent: `MP3 (${(blob.size / 1e6).toFixed(1).replace('.', ',')} MB)` });
        dl.onclick = () => download(blob, name);
        rows[i].bar.replaceWith(el('audio', { controls: true, src: r.url, preload: 'metadata' }), dl);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) }, lane));
    if (running !== run) return;
    say('Fertig. Du kannst die Tracks anhören und herunterladen.');
    $('zip').hidden = results.length < 2;
  } catch (e) {
    if (running === run) { console.error(e); run.alive.forEach(x => x.terminate()); clearResults(); say('Das Mischen hat nicht geklappt: ' + e.message, true); }
  } finally { if (running === run) { running = null; count(); } }
}

export function initTracks() {
  $('folder').onchange = e => { const f = [...e.target.files]; e.target.value = ''; loadStems(f, f[0]?.webkitRelativePath.split('/')[0] || ''); };
  $('build').onclick = build;
  // Immer nur eine Wiedergabe: sonst laufen Click und Band doppelt
  $('results').addEventListener('play', e => { stopSample(); pauseResults(e.target); }, true);
  $('diff').oninput = $('cue').oninput = () => { changed(); count(); };
  $('zip').onclick = async () => {
    const z = new JSZip(), song = clean($('tsong').value) || 'Lied';
    for (const r of results) z.file(r.name, r.blob, { compression: 'STORE' });
    download(await z.generateAsync({ type: 'blob' }), `${song} - Übe-Tracks.zip`);
  };
  draw();
}
