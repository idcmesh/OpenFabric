import { build } from 'esbuild';
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  cpSync,
  chmodSync,
  readdirSync,
  existsSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const repo = pkg.repository.url.split('github.com/')[1].replace(/\.git$/, '');
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('Expected owner/repo');
const opts = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  legalComments: 'inline',
  metafile: true,
};
mkdirSync('dist/site', { recursive: true });
cpSync('data', 'dist/data', { recursive: true });
const cli = await build({
  ...opts,
  entryPoints: ['cli/index.ts'],
  outfile: 'dist/cli.js',
  banner: { js: '#!/usr/bin/env node' },
});
chmodSync('dist/cli.js', 0o755);
const api = await build({ ...opts, entryPoints: ['core/index.ts'], outfile: 'dist/index.js' });
const browser = {
  ...opts,
  write: false,
  minify: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  jsx: 'automatic',
};
const worker = await build({ ...browser, entryPoints: ['web/worker.ts'] });
const app = await build({
  ...browser,
  entryPoints: ['web/main.tsx'],
  outdir: 'dist',
  define: {
    WORKER_SOURCE: JSON.stringify(worker.outputFiles[0].text),
    SOURCE_URL: JSON.stringify('https://github.com/' + repo),
  },
});
const get = (ext) => app.outputFiles.find((f) => f.path.endsWith(ext)).text;
const depLicenses = new Map();
for (const b of [cli, api, app, worker]) {
  for (const file of Object.keys(b.metafile.inputs)) {
    if (!file.startsWith('node_modules/')) continue;
    let dir = dirname(file);
    while (dir.startsWith('node_modules/') && !existsSync(join(dir, 'package.json'))) dir = dirname(dir);
    if (!dir.startsWith('node_modules/')) continue;
    const { name, version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (!name || depLicenses.has(name)) continue;
    const lic = readdirSync(dir).find((f) => /^licen[sc]e(\.(txt|md))?$/i.test(f));
    depLicenses.set(
      name,
      name +
        ' ' +
        version +
        ' · ' +
        license +
        '\n' +
        (lic ? readFileSync(join(dir, lic), 'utf8') : 'See https://www.npmjs.com/package/' + name),
    );
  }
}
const notices = Array.from(depLicenses.values()).join('\n\n');
writeFileSync('dist/THIRD-PARTY.txt', notices);
const distributionTerms = ['LICENSE', 'NOTICE', 'docs/ORIGINAL-LICENSE.txt']
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="' +
  pkg.description +
  '"><meta name="referrer" content="no-referrer"><title>GPU Fabric Planner · OpenFabric</title><style>' +
  get('.css') +
  '</style></head><body><div id="root"></div><noscript>Enable JavaScript to compute a fabric locally.</noscript><script>' +
  get('.js').replace(/<\/script/gi, '<\\/script') +
  '</script><!--\n' +
  (distributionTerms + '\n' + notices).replaceAll('--', '—') +
  '\n--></body></html>';
writeFileSync('dist/site/index.html', html);
console.log(
  'Built CLI, ESM library and self-contained static site (' + Buffer.byteLength(html) + ' bytes).',
);
