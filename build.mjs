// Baut alles in eine einzige Datei: docs/index.html (für GitHub Pages).
// Liegt die Originalvorlage im Ordner darüber, entsteht dort zusätzlich SheetMix.html.
import { build } from 'esbuild';
import JSZip from 'jszip';
import fs from 'node:fs';

process.chdir(new URL('.', import.meta.url).pathname.replace(/^\/(\w:)/, '$1').replaceAll('%20', ' '));
const ORIGINAL = '../Leadsheet Vorlage 2025.dotx', CLEAN = 'vorlage.dotx';

// Öffentlich kommt nur eine Kopie der Vorlage ohne Namen in den Dateieigenschaften
if (fs.existsSync(ORIGINAL)) {
  const zip = await JSZip.loadAsync(fs.readFileSync(ORIGINAL)), f = 'docProps/core.xml', date = new Date('2025-01-01T00:00:00Z');
  const core = (await zip.file(f).async('string')).replace(/(<(dc:creator|cp:lastModifiedBy)>)[^<]*/g, '$1SheetMix');
  zip.file(f, core);
  for (const e of Object.values(zip.files)) e.date = date;
  fs.writeFileSync(CLEAN, await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}

const common = { bundle: true, minify: true, write: false, target: 'es2023', charset: 'utf8', logLevel: 'warning' };
const worker = (await build({ ...common, entryPoints: ['src/mix-worker.js'], format: 'iife' })).outputFiles[0].text;
const r = await build({
  ...common,
  entryPoints: ['src/app.js'], format: 'esm',
  external: ['node:*', 'module', 'fs', 'url', 'canvas'],
  plugins: [{ name: 'vorlage', setup(b) {
    b.onResolve({ filter: /^worker$/ }, () => ({ path: 'worker', namespace: 'worker' }));
    b.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: worker, loader: 'text' }));
    b.onResolve({ filter: /^template$/ }, () => ({ path: 'template', namespace: 'vorlage' }));
    b.onLoad({ filter: /.*/, namespace: 'vorlage' }, () => ({ contents: fs.readFileSync(CLEAN), loader: 'binary' }));
  } }],
});

// Carlito ersetzt Calibri auf Geräten ohne Office-Schriften (gleiche Zeichenbreiten)
const font = w => `@font-face { font-family: Carlito; font-weight: ${w}; src: url(data:font/woff2;base64,${fs.readFileSync(`node_modules/@fontsource/carlito/files/carlito-latin-${w}-normal.woff2`).toString('base64')}) format("woff2"); }\n`;
// Public Sans ersetzt Aptos, das es nur in Word gibt. Verkleinert ist sie fast genauso breit
const text = w => `@font-face { font-family: "Public Sans"; font-weight: ${w}; size-adjust: 92.5%; src: url(data:font/woff2;base64,${fs.readFileSync(`node_modules/@fontsource/public-sans/files/public-sans-latin-${w}-normal.woff2`).toString('base64')}) format("woff2"); }\n`;
const css = font(400) + font(700) + text(400) + text(700) + fs.readFileSync('src/style.css', 'utf8');
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const html = fs.readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);

fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/index.html', html);
fs.writeFileSync('docs/.nojekyll', '');
if (fs.existsSync(ORIGINAL)) fs.writeFileSync('../SheetMix.html', html);
console.log(`Fertig: ${Math.round(html.length / 1024)} KB`);
