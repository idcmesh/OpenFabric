import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { plan, parseProject, calculateFabric } from '../dist/index.js';
import Excel from 'exceljs';
mkdirSync('test-results', { recursive: true });
const cwd = mkdtempSync('test-results/cli-');
const cli = resolve('dist/cli.js');
const run = (...flags) => execFileSync(process.execPath, [cli, ...flags], { cwd, encoding: 'utf8' });
const args = ['--gpu', 'B300', '--count', '1024', '--fabric', 'roce', '--rate', '800g'];
const out = JSON.parse(run(...args, '--json', '--save', 'project.json', '--export', 'bom.csv'));
assert.equal(out.stats.modules, 4096);
const r = plan({ gpu: 'B300', count: 1024, fabric: 'roce', rate: 800 }).result;
assert.deepEqual(out.stats, r.stats);
const read = (f) => readFileSync(cwd + '/' + f, 'utf8');
assert.match(read('bom.csv'), /Purchase Qty/);
assert.deepEqual(calculateFabric(parseProject(read('project.json'))).stats, r.stats);
for (const ext of ['json', 'svg', 'xlsx']) run('--input', 'project.json', '--export', 'report.' + ext);
assert.deepEqual(JSON.parse(read('report.json')).stats, r.stats);
assert.match(read('report.svg'), /<svg .+1,024 GPUs/);
const book = new Excel.Workbook();
await book.xlsx.readFile(cwd + '/report.xlsx');
assert.equal(book.worksheets.length, 14);
assert.equal(book.getWorksheet('08 Port Mapping').rowCount, r.stats.links + 1);
assert.equal(JSON.parse(run('--research', '6.4t')).watts, 32);
assert.equal(spawnSync(process.execPath, [cli, '--count', '0'], { cwd }).status, 1);
assert.equal(
  spawnSync(process.execPath, [cli, '--gpu', 'H100', '--count', '2500', '--tiers', '2'], { cwd }).status,
  2,
);
const html = readFileSync('dist/site/index.html', 'utf8');
assert.doesNotMatch(
  html,
  /\/api\/inquiry|turnstile|FEISHU_APP|whatsapp|<script src=|<link rel="stylesheet"/i,
);
console.log('CLI/API equivalence, JSON, CSV, SVG, 14-sheet XLSX and standalone assets passed.');
