// Füllt die Wordvorlage. Kopf, Seitenränder und Formate kommen aus der .dotx.
import JSZip from 'jszip';
import { CHORD, SUP, PAGE, BODY_H, NOTE, NOTE_LH } from './layout.js';
import { creditLines } from './render.js';

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const tw = pt => Math.round(pt * 20);
const half = pt => Math.round(pt * 2);
const txt = t => `<w:t xml:space="preserve">${esc(t)}</w:t>`;
const sz = pt => `<w:sz w:val="${half(pt)}"/><w:szCs w:val="${half(pt)}"/>`;
const chordRpr = (pt, sup) => `<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:b/><w:noProof/><w:color w:val="FF0000"/>${sz(pt)}${sup ? '<w:vertAlign w:val="superscript"/>' : ''}</w:rPr>`;
const TAB = '<w:r><w:tab/></w:r>';
const BLUE = '1F4E9E';

// cue: undefined = Blatt ohne Cue-Spalte, sonst { text, size, x, gap }
function para(h, gap, tabs, runs, brk, cue) {
  if (cue?.text) { tabs = [...tabs, cue.x]; runs += `${TAB}<w:r><w:rPr><w:b/><w:color w:val="${BLUE}"/>${sz(cue.size)}</w:rPr>${txt(cue.text)}</w:r>`; }
  const t = [...new Set(tabs.map(tw))].filter(v => v > 0).sort((a, b) => a - b).map(v => `<w:tab w:val="left" w:pos="${v}"/>`);
  if (cue) t.splice(cue.text ? -1 : t.length, 0, `<w:tab w:val="bar" w:pos="${tw(cue.x - cue.rule / 2)}"/>`);
  return `<w:p><w:pPr>${t.length ? `<w:tabs>${t.join('')}</w:tabs>` : ''}<w:spacing w:before="${tw(gap)}" w:after="0" w:line="${tw(h)}" w:lineRule="exact"/></w:pPr>${brk ? `<w:r><w:br w:type="${brk}"/></w:r>` : ''}${runs}</w:p>`;
}

function rowXml(r, size, brk, geo) {
  const cue = i => (geo ? { ...geo, text: r.cueLines[i], size } : undefined);
  return mainXml(r, size, brk, cue) + (r.extra || []).map(text => para(r.kind === 'pair' ? r.h / 2 : r.h, 0, [], '', null, { ...geo, text, size })).join('');
}
function mainXml(r, size, brk, cue) {
  const cs = half(size * CHORD) / 2, plain = `<w:rPr>${sz(size)}</w:rPr>`;
  const lh = r.kind === 'pair' ? r.h / 2 : r.h;
  if (r.kind === 'head') return para(lh, r.gap, [], `<w:r><w:rPr><w:b/><w:bCs/>${sz(size)}</w:rPr>${txt(r.text)}</w:r>`, brk, cue(0));
  const chordRuns = c => (c.bar ? `<w:r>${chordRpr(cs)}<w:sym w:font="Symbol" w:char="F0BD"/></w:r>` : '') + c.parts.map(p => `<w:r>${chordRpr(cs, p.sup)}${txt(p.t)}</w:r>`).join('');
  const lyricRun = l => `<w:r>${plain}${txt(l.text)}</w:r>`;
  const line = cells => cells.map(c => (c.x > 0.02 ? TAB : '') + c.xml).join('');
  const chords = r.chords.map(c => ({ x: c.x, xml: chordRuns(c) })), lyric = r.lyric.map(l => ({ x: l.x, xml: lyricRun(l) }));
  if (r.kind === 'bars') { const all = [...chords, ...lyric].sort((a, b) => a.x - b.x); return para(lh, r.gap, all.map(c => c.x), line(all), brk, cue(0)); }
  if (r.kind === 'text') return para(lh, r.gap, lyric.map(c => c.x), line(lyric), brk, cue(0));
  return para(lh, r.gap, chords.map(c => c.x), line(chords), brk, cue(0)) + para(lh, 0, lyric.map(c => c.x), line(lyric), null, cue(1));
}

// Sheets: Tabelle wie in der Vorlage, links der Text, rechts die Cues. Jede Zeile der Tabelle füllt eine Spalte
// des Blatts (Höhe = Satzspiegel), die nächste rutscht dadurch von selbst in die nächste Spalte
function table(lay) {
  const w = [tw(lay.geo.x), 998], none = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`).join('');
  const cell = (i, xml, mar = '') => `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/>${mar}</w:tcPr>${xml || '<w:p/>'}</w:tc>`;
  const notes = list => {
    let y = 0;
    return list.map(o => { const g = o.y - y; y = o.y + o.lines.length * NOTE_LH; return o.lines.map((t, i) => para(NOTE_LH, i ? 0 : g, [], `<w:r><w:rPr>${sz(NOTE)}</w:rPr>${txt(t)}</w:r>`)).join(''); }).join('');
  };
  const rows = lay.pages.flatMap((p, i) => p.map((c, k) => `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${tw(BODY_H)}"/></w:trPr>${cell(0, c.map(r => rowXml(r, lay.size)).join(''))}${cell(1, notes(lay.notes[i][k]), '<w:tcMar><w:right w:w="0" w:type="dxa"/></w:tcMar>')}</w:tr>`)).join('');
  if (!rows) return '<w:p/>';
  return `<w:tbl><w:tblPr><w:tblStyle w:val="Tabellenraster"/><w:tblW w:w="${w[0] + w[1]}" w:type="dxa"/><w:tblInd w:w="-289" w:type="dxa"/><w:tblBorders>${none}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0"/></w:tblPr><w:tblGrid>${w.map(v => `<w:gridCol w:w="${v}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>${para(1, 0, [], '')}`;
}

export async function buildDocx(templateBytes, song, label, lay, note) {
  const zip = await JSZip.loadAsync(templateBytes);
  const edit = async (f, fn) => zip.file(f, fn(await zip.file(f).async('string')));

  await edit('[Content_Types].xml', x => x.replace('wordprocessingml.template.main+xml', 'wordprocessingml.document.main+xml')
    .replace('</Types>', '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'));
  await edit('word/_rels/document.xml.rels', x => x.replace('</Relationships>', '<Relationship Id="rIdFoot" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>'));

  // Kopftabelle: 0 Tonart, 1 Titel, 3 Takt, 4 Feld unter der Tonart, 7 Tempo
  const cell = { 0: label, 1: song.title, 3: song.time, 7: song.tempo ? song.tempo + ' Bpm' : '', ...(note && { 4: note }) };
  await edit('word/header1.xml', x => {
    let i = -1;
    return x.replace(/<w:tc>.*?<\/w:tc>/gs, tc => {
      const v = cell[++i];
      if (v === undefined) return tc;
      const pPr = /<w:pPr>.*?<\/w:pPr>/s.exec(tc)?.[0] || '';
      const run = `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:b/>${i === 1 ? '<w:sz w:val="28"/><w:szCs w:val="28"/>' : ''}</w:rPr>${txt(v)}</w:r>`;
      return tc.replace(/<w:p[ >].*<\/w:p>/s, `<w:p>${i === 1 ? '<w:pPr><w:jc w:val="center"/></w:pPr>' : pPr}${run}</w:p>`);
    });
  });

  await edit('word/document.xml', x => {
    const cols = lay.pages.flat();
    const body = !lay.cue ? table(lay) : cols.map((c, i) => {
      const brk = i === 0 ? null : 'column';
      return c.map((r, k) => rowXml(r, lay.size, k === 0 ? brk : null, lay.cue)).join('');
    }).join('') || '<w:p/>';
    let sect = /<w:sectPr[ >].*<\/w:sectPr>/s.exec(x)[0];
    sect = sect.replace(/(<w:headerReference[^>]*\/>)/, '$1<w:footerReference w:type="default" r:id="rIdFoot"/>')
      .replace(/w:bottom="\d+"/, `w:bottom="${tw(PAGE.bottom - 3)}"`).replace(/w:footer="\d+"/, 'w:footer="200"').replace(/w:header="\d+"/, `w:header="${tw(PAGE.head)}"`)
      .replace(/<w:cols[^>]*\/>/, lay.cols === 1 ? '<w:cols w:space="708"/>' : `<w:cols w:num="2" w:space="${lay.cue ? tw(lay.cue.space) : 708}"/>`);
    if (lay.cue) sect = sect.replace(/w:right="\d+"/, `w:right="${tw(lay.cue.right)}"`);
    return x.replace(/<w:body>.*<\/w:body>/s, () => `<w:body>${body}${sect}</w:body>`);
  });

  const foot = creditLines(song).map(l => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="160" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:color w:val="666666"/>${sz(6.5)}</w:rPr>${txt(l)}</w:r></w:p>`).join('') || '<w:p/>';
  zip.file('word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${foot}</w:ftr>`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

// Zeichenbreiten von Aptos/Calibri, damit Akkorde in Word exakt sitzen, auch wenn der Browser Aptos nicht hat
export const wordMeasure = widths => (text, kind) => [...text].reduce((n, c) => n + (widths[kind][c] ?? widths[kind].n), 0) / 1000;
