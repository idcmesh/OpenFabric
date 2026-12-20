import test from 'node:test';
import assert from 'node:assert/strict';
import { project, change } from '../core/config';
import { calculateFabric, createCalculationSession } from '../core/engine';
import { summarize } from '../core/view';
import { csv, headings, mappingFile, row, safe, sheets } from '../core/report';
import { portSearch } from '../core/ports';
import { readAudit } from '../core/audit';
import { workbook } from '../core/workbook';

const small = () => change(project(), 'quantity', 64);
test('financial changes share one physical plan and preserve power checks', () => {
  const p = small(),
    run = createCalculationSession(),
    base = run(p);
  const sku = base.bom.find((item) => item.kind === 'Module')!.sku;
  const modified = {
    ...p,
    config: { ...p.config, spare: 8, minimum: 1, maxW: 19, electricity: 0.25, expansion: 10 },
    overrides: { [sku]: { price: 100, watts: 23, peak: 20, count: 5 } },
  };
  const r = run(modified);
  assert.equal(base.edges, r.edges);
  assert.equal(summarize(base).groups, summarize(r).groups);
  assert.deepEqual(r, calculateFabric(modified));
  assert.ok(r.issues.some((x) => x.id === 'VAL-15'));
  assert.deepEqual(run(p), calculateFabric(p));
  assert.deepEqual(base, calculateFabric(p));
  const patch = { link: 1, side: 'b' as const, device: r.edges[0].b.device.id, meters: 7 };
  const all = { ...patch, meters: 8, all: true };
  const first = run({ ...p, patches: [all, patch] });
  const second = run({ ...p, patches: [patch, all] });
  assert.equal(first.edges[0].meters, 7);
  assert.equal(second.edges[0].meters, 8);
  assert.notEqual(first.edges, second.edges);
  const next = change(p, 'quantity', 128);
  assert.deepEqual(run(next), calculateFabric(next));
  assert.throws(() => run({ ...p, config: { ...p.config, spare: Infinity } }), /spare/);
});
test('port search matches the original 23-column substring and ordering rules', () => {
  for (const p of [small(), change(small(), 'media', 'AOC')]) {
    const r = calculateFabric(p),
      search = portSearch(r);
    const records = r.edges.map((_, i) => row(r, i));
    for (const q of [
      '',
      'tr',
      'TRX-',
      'TRX-1',
      'trx-1 ',
      'trx-123 ',
      'CBL-2 ',
      'LNK-1 ',
      'LNK-12',
      '0 ',
      'cpo',
      'aoc',
      'draft',
      'no match',
      '',
    ]) {
      const found = records.filter((line) => line.join(' ').toLowerCase().includes(q.toLowerCase()));
      for (const start of [0, 42]) {
        assert.deepEqual(search(q, start, 42), {
          rows: found.slice(start, start + 42),
          count: found.length,
          start,
          request: 42,
        });
      }
    }
  }
});
test('segmented CSV is byte-identical and the auditor handles chunk boundaries and late errors', async () => {
  const r = calculateFabric(change(small(), 'quantity', 512));
  const output = mappingFile(r);
  assert.deepEqual(
    Buffer.from(await output.arrayBuffer()),
    Buffer.from(csv([headings, ...r.edges.map((_, i) => row(r, i))])),
  );
  const audit = await readAudit(new File([output], 'map.csv'), r);
  assert.equal(audit.rows, r.edges.length);
  assert.equal(audit.findings.filter((f) => f.level === 'Critical').length, 0);
  const lines = 'SKU,Qty,Notes\r\n' + 'mock,1,"A,\r\nB"\r\n'.repeat(20000);
  assert.equal((await readAudit(new File([lines], 'data.csv'), r)).rows, 20000);
  await assert.rejects(readAudit(new File([lines, '=X,1,invalid'], 'data.csv'), r), /Formula/);
  await assert.rejects(
    readAudit(new File(['SKU,Qty\n' + 'sku,1\n'.repeat(110001)], 'data.csv'), r),
    /110,000/,
  );
});
test('all workbook cells match source data including locks, SKU edits and design comparison', async () => {
  const p = small(),
    a = calculateFabric(p);
  p.locks = ['gpus'];
  p.overrides[a.bom[0].sku] = { price: 456.25 };
  const r = calculateFabric(p);
  const { default: Excel } = await import('exceljs');
  const book = new Excel.Workbook();
  await book.xlsx.load(await workbook(r, p, a));
  assert.equal(book.worksheets.length, 14);
  for (const [name, lines] of sheets(r, p, a)) {
    const sheet = book.getWorksheet(name)!;
    assert.equal(sheet.views[0].state, 'frozen');
    assert.equal(sheet.getRow(1).height, 22);
    if (name.startsWith('08')) for (let i = 0; i < r.edges.length; i++) lines.push(row(r, i));
    assert.equal(sheet.rowCount, lines.length);
    lines.forEach((line, i) =>
      line.forEach((cell, j) =>
        assert.equal(
          sheet.getCell(i + 1, j + 1).value,
          safe(cell),
          name + ' ' + (i + 1) + '/' + (j + 1),
        ),
      ),
    );
  }
});
