// Liest Textläufe mit Position und Farbe aus einem PDF. Läuft im Hauptthread (kein Worker),
// damit die App auch per Doppelklick als einzelne HTML-Datei funktioniert.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
globalThis.pdfjsWorker = worker;

const ws = /\s/;

// Ein Textlauf pro BT/ET-Block. SongSelect schreibt jede Silbe und jeden Akkord als
// eigenen Block, deshalb bleiben hier echte Leerzeichen und die Akkordfarbe erhalten.
async function rawRuns(page) {
  const { OPS } = pdfjs;
  const ops = await page.getOperatorList();
  const runs = [];
  let color = '#000000', stack = [], cur = null;
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(color);
    else if (fn === OPS.restore) color = stack.pop() ?? color;
    else if (fn === OPS.setFillRGBColor) color = String(args[0]);
    else if (fn === OPS.beginText) cur = { str: '', color };
    else if (fn === OPS.endText) { if (cur?.str.trim()) runs.push(cur); cur = null; }
    else if (fn === OPS.showText && cur) {
      cur.color = color;
      for (const g of args[0]) if (typeof g !== 'number') cur.str += g.unicode;
    }
  });
  return runs;
}

// Ordnet die Textläufe zeichenweise den Positionen aus getTextContent zu.
function locate(runs, items) {
  const chars = [];
  for (const it of items) [...it.str].forEach((c, k, all) => {
    if (!ws.test(c)) chars.push({ c, it, x: it.x + it.w * k / all.length, end: it.x + it.w * (k + 1) / all.length });
  });
  let p = 0;
  const out = [];
  for (const r of runs) {
    const want = [...r.str].filter(c => !ws.test(c));
    const got = chars.slice(p, p + want.length);
    if (got.length !== want.length || got.some((g, k) => g.c !== want[k])) return null;
    p += want.length;
    const a = got[0], b = got.at(-1);
    out.push({ str: r.str.replace(/\s+/g, ' '), x: a.x, y: a.it.y, w: b.end - a.x, size: a.it.size, font: a.it.font, color: r.color });
  }
  return out;
}

export async function readPdf(data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent({ disableNormalization: true });
    const items = tc.items.filter(i => i.str && i.str.trim()).map(i => {
      const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
      return { str: i.str, x, y, w: i.width, size: Math.hypot(i.transform[2], i.transform[3]), font: i.fontName, color: null };
    });
    pages.push({ width: vp.width, height: vp.height, items: locate(await rawRuns(page), items) ?? items });
  }
  return pages;
}
