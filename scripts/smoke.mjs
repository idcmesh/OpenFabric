// Exercise the minified, standalone UI with a local DOM and real worker threads.
import { JSDOM } from 'jsdom';
import { Worker } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { indexedDB } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { fireEvent, getByLabelText, getByText } from '@testing-library/dom';
let created = 0,
  calculations = 0;
let holdNextView = false,
  releaseView;
const blobs = new Map(),
  downloads = [],
  requests = [],
  threads = new Set();
const html = readFileSync('dist/site/index.html', 'utf8');
const offline = process.argv.includes('--offline');
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: offline ? 'file:///GPU-Fabric-Planner.html' : 'https://offline.test/gpu-fabric-planner/',
  beforeParse(w) {
    w.indexedDB = indexedDB;
    w.Blob = Blob;
    w.URL.createObjectURL = (b) => {
      const url = 'blob:' + blobs.size;
      blobs.set(url, b);
      return url;
    };
    w.URL.revokeObjectURL = (url) => blobs.delete(url);
    w.HTMLAnchorElement.prototype.click = function () {
      downloads.push([this.download, blobs.get(this.href)]);
    };
    w.fetch = (...xs) => {
      requests.push(xs);
      throw Error('Unexpected network call');
    };
    w.Worker = class {
      constructor(url) {
        created++;
        blobs
          .get(url)
          .text()
          .then((text) => {
            if (this.closed) return;
            this.thread = new Worker(
              `const {parentPort}=require('node:worker_threads')
 global.self=global;global.postMessage=x=>parentPort.postMessage(x)
 parentPort.on('message',data=>self.onmessage({data}));
 ` + text,
              { eval: true },
            );
            threads.add(this.thread);
            this.thread.on('message', (data) => {
              if (data.view && holdNextView) {
                holdNextView = false;
                const handler = this.onmessage;
                releaseView = () => handler({ data });
              } else this.onmessage({ data });
            });
            this.thread.on('error', (e) => {
              console.error(e.message);
              this.onerror(e);
            });
            for (const v of this.pending ?? []) this.thread.postMessage(v);
          });
      }
      postMessage(x) {
        if (x.op === 'calculate') calculations++;
        if (this.thread) this.thread.postMessage(x);
        else (this.pending ??= []).push(x);
      }
      terminate() {
        this.closed = true;
        this.thread?.terminate();
        threads.delete(this.thread);
      }
    };
  },
});
const { document } = dom.window,
  body = document.getElementById('root');
const click = (t) => fireEvent.click(getByText(body, t));
const label = (t) => getByLabelText(body, t);
async function wait(check, ms = 8000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms)
      throw Error('Timeout · ' + check + ' · ' + body.textContent.slice(0, 1600));
    await sleep(30);
  }
}
const ready = () => !body.querySelector('.of-loading') && !!body.querySelector('.of-grid');
try {
  await wait(ready);
  assert.match(body.textContent, /8,603/);
  assert.equal(body.querySelectorAll('.of-field').length, 6);
  assert.ok(body.textContent.includes('GPU Fabric Planner'));
  assert.equal(body.querySelectorAll('form').length, 0);
  const repo = 'https://github.com/idcmesh/OpenFabric';
  const tool = 'https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator';
  const urls = Array.from(body.querySelectorAll('.gfp-header a, .gfp-footer a'), (a) => a.href);
  assert.deepEqual(urls, [
    repo + '/blob/main/docs/methodology.md',
    repo,
    repo + '/blob/main/CONTRIBUTING.md',
    tool,
  ]);
  if (offline) {
    assert.equal(body.querySelector('[aria-label="Share design"]'), null);
  } else {
    fireEvent.click(label('Share design'));
    await wait(() => body.querySelector('input[aria-label="Share link"]'));
    assert.ok(label('Share link').value.startsWith('https://offline.test/gpu-fabric-planner/#rules='));
    assert.ok(!label('Share link').value.includes('electricity'));
  }
  click('Compare Designs');
  await wait(() => body.textContent.includes('Design A · locked'));
  fireEvent.change(label('GPU quantity'), { target: { value: '512' } });
  await wait(() => ready() && body.textContent.includes('512 GPUs'));
  click('Overview');
  click('Ports');
  await wait(() => body.textContent.includes('LNK-1'));
  assert.ok(body.querySelectorAll('tbody tr').length < 50);
  fireEvent.change(label('Search ports'), { target: { value: 'TRX-1 ' } });
  await wait(() => body.textContent.includes('2 links ·'));
  click('BOM');
  await wait(() => body.textContent.includes('980-9I51A-00NS00'));
  fireEvent.change(label('980-9I51A-00NS00 price'), { target: { value: '482.97' } });
  await sleep(100);
  await wait(ready);
  click('Project');
  click('Save local draft');
  await wait(() => body.textContent.includes('Draft saved'));
  click('Engineering Mode');
  await wait(() => body.textContent.includes('Compute & NIC mapping'));
  const beforeLock = calculations;
  fireEvent.click(label('Lock GPUs / node'));
  await sleep(100);
  await wait(ready);
  assert.ok(label('GPUs / node').disabled);
  assert.equal(calculations, beforeLock);
  assert.equal(created, 1);
  click('Quick Estimate');
  click('Export BOM');
  if (offline) {
    assert.equal(body.querySelector('.gfp-quote'), null);
  } else {
    const target = new URL(body.querySelector('.gfp-quote a').href);
    assert.equal(target.origin + target.pathname + target.search, tool + '?intent=pricing');
    assert.ok(target.hash.includes('quantity=512'));
    assert.doesNotMatch(target.hash, /482.97|electricity|overrides/);
  }
  click('CSV · purchase BOM');
  await wait(() => downloads.length === 1);
  assert.match(await downloads[0][1].text(), /482.97/);
  click('Export BOM');
  click('Excel · 14 sheets');
  await wait(() => downloads.length === 2, 20000);
  assert.ok(downloads[1][1].size > 10000);
  const { default: Excel } = await import('exceljs');
  const book = new Excel.Workbook();
  await book.xlsx.load(await downloads[1][1].arrayBuffer());
  assert.equal(
    book
      .getWorksheet('02 Configuration')
      .getRows(1, 100)
      .find((x) => x.getCell(1).value === 'gpus')
      .getCell(4).value,
    'true',
  );
  click('Engineering Mode');
  await wait(() => body.textContent.includes('Compute & NIC mapping') && label('GPUs / node').disabled);
  fireEvent.click(label('Undo'));
  await wait(() => !label('GPUs / node').disabled);
  fireEvent.click(label('Redo'));
  await wait(() => body.textContent.includes('Compute & NIC mapping') && label('GPUs / node').disabled);
  click('Quick Estimate');
  await sleep(100);
  assert.equal(calculations, beforeLock);
  holdNextView = true;
  fireEvent.change(label('GPU quantity'), { target: { value: '128' } });
  await wait(() => releaseView);
  fireEvent.change(label('GPU quantity'), { target: { value: '256' } });
  await wait(() => body.querySelector('.of-loading'));
  click('Cancel');
  await sleep(120);
  assert.match(body.textContent, /Processing canceled/);
  assert.equal(threads.size, 0);
  click('Retry');
  await wait(ready);
  assert.equal(threads.size, 1);
  click('Compare A/B');
  await wait(() => body.textContent.includes('256 GPUs'));
  releaseView();
  await sleep(80);
  assert.ok(body.textContent.includes('256 GPUs'));
  click('Future Lab');
  await wait(() => body.textContent.includes('64 strands'));
  assert.ok(!body.textContent.includes('Export BOM'));
  assert.deepEqual(requests, []);
  console.log(
    dom.window.location.protocol,
    'DOM + worker passed · estimate, comparison, virtual ports, BOM pricing, IndexedDB, locks, undo/redo, CSV/XLSX, cancellation, stale replies, lab, zero fetches',
  );
} finally {
  for (const w of threads) await w.terminate();
  dom.window.close();
}
