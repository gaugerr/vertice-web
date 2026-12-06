import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
// Orçamentos (gzip): o chunk inicial é o que bloqueia a primeira tela; o total inclui as rotas
// carregadas depois, que o service worker baixa na instalação.
const INITIAL_KIB = 225;
const TOTAL_KIB = 300;
const files = await readdir('dist/assets');
const sizes = await Promise.all(
  files
    .filter((f) => /\.(js|css)$/.test(f))
    .map(async (file) => ({
      file,
      gzip: gzipSync(await readFile(`dist/assets/${file}`)).length,
    })),
);
console.table(sizes.map(({ file, gzip }) => ({ file, 'gzip KiB': (gzip / 1024).toFixed(1) })));
const html = await readFile('dist/index.html', 'utf8');
const initialFiles = new Set(
  [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]),
);
const sum = (list) => list.reduce((n, s) => n + s.gzip, 0);
const js = sizes.filter((s) => s.file.endsWith('.js'));
const initial = js.filter((s) => initialFiles.has(s.file));
if (!initial.length) throw new Error('Initial JS chunk not found in dist/index.html');
console.log(`Initial JS: ${(sum(initial) / 1024).toFixed(1)} KiB gzip (limit ${INITIAL_KIB})`);
console.log(
  `All application JS, including lazy routes: ${(sum(js) / 1024).toFixed(1)} KiB gzip (limit ${TOTAL_KIB})`,
);
if (sum(initial) > INITIAL_KIB * 1024)
  throw new Error(`Initial JavaScript exceeds the ${INITIAL_KIB} KiB gzip budget`);
if (sum(js) > TOTAL_KIB * 1024)
  throw new Error(`JavaScript exceeds the ${TOTAL_KIB} KiB gzip budget`);
