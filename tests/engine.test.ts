import test from 'node:test';
import assert from 'node:assert/strict';
import { project, Config, change, parseProject, serialize, research, presets } from '../core/config';
import { calculateFabric, compare } from '../core/engine';
import { benchmark } from '../core/reference';
import { optical, validatePorts, portId } from '../core/physical';
import { split, bwRatio, clos, sizing } from '../core/topology';
import { csv, headings, row, sheets } from '../core/report';
import { audit, readAudit } from '../core/audit';
import { workbook } from '../core/workbook';
import { shareHash, fromHash, reset } from '../web/local';
import { initial, pages } from '../core/pages';
const make = (c: Partial<Config> = {}, name = 'Custom Architecture') => {
  const p = project(name);
  Object.assign(p.config, c);
  return calculateFabric(p);
};
const ref = calculateFabric(project()),
  regular = make({ ratio: 2 });
test('TC01–08 · bandwidth and integer Clos', () => {
  assert.deepEqual(split(64, 1), { down: 32, up: 32 });
  assert.deepEqual(split(64, 2), { down: 42, up: 22 });
  assert.equal(regular.stats.leaf, 25);
  assert.equal(regular.edges.filter((e) => e.segment === 'Trunk').length, 550);
  assert.deepEqual(clos(25, 22, 64), { lower: 9, count: 11, k: 2 });
  assert.equal(regular.stats.spine, 11);
  assert.equal(regular.topology.devices.find((x) => x.role === 'Spine')!.down, 50);
  assert.equal(regular.topology.limit, 2688);
  const extra = make({ ratio: 2, gpus: 1, ports: 1, quantity: 2689 });
  assert.equal(extra.status, 'INVALID');
  assert.equal(extra.issues[0].id, 'VAL-16');
  assert.equal(bwRatio(32, 16, 400, 800), 1);
});
function access(q: number, group: number, leaf = 'Custom', ports = 2, media = 'Optical', nodes = 1) {
  const r = make({
    gpus: 1,
    cages: 2,
    quantity: nodes,
    hostGroup: q,
    group,
    ports,
    down: 800,
    up: 800,
    leaf,
    media,
    provision: 'Active Only',
    access: 3,
  });
  return r.modules.filter((m) => m.segment === 'Access');
}
test('TC09–14 · device-local module sharing and CPO', () => {
  assert.equal(access(1, 1).length, 4);
  assert.equal(access(1, 2).length, 3);
  assert.equal(access(2, 2).length, 2);
  assert.equal(access(1, 1, 'Custom CPO', 1).length, 1);
  const cpo = make({ leaf: 'Custom CPO', spine: 'Custom CPO' });
  assert.equal(cpo.modules.filter((m) => m.segment === 'Trunk').length, 0);
  assert.equal(access(1, 1, 'Custom', 1, 'AOC').length, 0);
  const direct = make({ media: 'AOC', quantity: 1, gpus: 1, ports: 1 });
  assert.equal(direct.cables.filter((x) => x.medium === 'AOC').length, 1);
});
test('TC15–21 · physical constraints', () => {
  assert.equal(optical(800, 'DR4').active, 8);
  assert.equal(optical(800, 'DR8').active, 16);
  assert.ok(
    ref.topology.devices
      .filter((x) => x.role === 'Leaf')
      .every((x) => x.used === 64 && x.down + x.up === 128),
  );
  const e = ref.edges[0].a;
  let issue = '';
  validatePorts(new Set([portId(e)]), e, (id) => (issue = id));
  assert.equal(issue, 'VAL-03');
  for (const [c, id] of [
    [{ lane: 100, peerLane: 200 }, 'VAL-07'],
    [{ access: 600 }, 'VAL-14'],
    [{ polish: 'UPC' }, 'VAL-12'],
  ] as const)
    assert.ok(make(c).issues.some((x) => x.id === id && x.level === 'Critical'));
});
test('TC22–24 · separate devices and dual plane accounting', () => {
  assert.equal(access(2, 1, 'Custom', 1, 'Optical', 2).filter((m) => m.role === 'Node').length, 2);
  assert.equal(access(2, 1).filter((m) => m.role === 'Node').length, 1);
  assert.equal(ref.topology.endpoints, 4096);
  assert.equal(ref.modules.find((m) => m.role === 'Node')!.planes.length, 2);
});
test('TC25–28 · Table 7 quantities and spares', () => {
  const bare = make({ spare: 0 }, project().config.preset);
  assert.ok(benchmark(bare).every((x) => x.difference === 0));
  assert.equal(bare.stats.purchase, 8192);
  assert.equal(ref.stats.purchase, 8603);
  assert.equal(ref.stats.cablePurchase, 8602);
  assert.equal(ref.power.typical, bare.power.typical);
  assert.deepEqual(
    ref.bom.filter((x) => x.kind === 'Module').map((x) => x.spares),
    [103, 308],
  );
  assert.equal(new Set(ref.modules.map((m) => m.id)).size, 8192);
  assert.equal(new Set(ref.edges.flatMap((e) => [portId(e.a), portId(e.b)])).size, 16384);
});
test('TC29–31 · custom state, locks, evidence and prices', () => {
  const p = change(project(), 'quantity', 123);
  p.locks = ['planes'];
  const b = change(p, 'preset', 'DGX H100');
  assert.equal(b.config.quantity, 123);
  assert.equal(b.config.planes, 2);
  assert.equal(reset(b, ['quantity']).config.quantity, 2048);
  assert.equal(regular.status, 'PENDING_VERIFICATION');
  assert.equal(regular.cost.capex, null);
  assert.equal(regular.cost.tco5, null);
  const q = project();
  q.config.electricity = 0.1;
  for (const b of ref.bom) q.overrides[b.sku] = { price: 2 };
  const costed = calculateFabric(q);
  assert.equal(
    costed.cost.capex,
    ref.bom.reduce((n, b) => n + 2 * b.purchase, 0),
  );
  assert.ok(costed.cost.tco5! > costed.cost.capex!);
  assert.equal(compare(ref, costed).at(-1)![3], null);
});
test('TC32–33 · lab isolation and deterministic projects', () => {
  assert.deepEqual(
    [
      research(6400, 200, 1, 5).strands,
      research(6400, 400, 1, 5).strands,
      research(6400, 200, 4, 5).strands,
    ],
    [64, 32, 16],
  );
  assert.equal('bom' in research(6400, 200, 1, 5), false);
  assert.throws(() => make({ down: 6400 }));
  const p = project();
  assert.deepEqual(calculateFabric(parseProject(serialize(p))).bom, ref.bom);
  assert.throws(() => parseProject(serialize(p).replace('2.0.0', '1.0.0')));
});
test('Share, export sanitization and incomplete evidence', () => {
  const p = project();
  p.config.electricity = 9.87;
  p.overrides.private = { price: 98543 };
  const hash = shareHash(p);
  assert.doesNotMatch(hash, /private|98543|9.87|price|customer/i);
  assert.deepEqual(fromHash(hash).config, project().config);
  assert.match(csv([[' =SUM(1)', '+cmd', '-1', '@cmd']]), /"' =SUM/);
  assert.throws(() =>
    audit(ref, [
      [
        ['SKU', 'Qty'],
        ['=A1', 2],
      ],
    ]),
  );
  assert.ok(
    audit(ref, [
      [
        ['SKU', 'Qty'],
        ['none', 1],
      ],
    ]).findings.some((x) => x.level === 'Insufficient Data' && x.item === 'Connectivity'),
  );
  assert.ok(
    audit(ref, [[headings, row(ref, 0), row(ref, 0)]]).findings.some((x) =>
      x.detail.includes('Duplicate port'),
    ),
  );
  assert.equal(sheets(ref, p).length, 14);
});
test('All site presets, 3 tiers, mixed rates and reservation', () => {
  for (const slug in pages) {
    const r = calculateFabric(initial(slug));
    assert.notEqual(r.status, 'INVALID', slug);
  }
  for (const name in presets) {
    const r = calculateFabric(project(name));
    assert.notEqual(r.status, 'INVALID', name);
    assert.ok(r.topology.devices.every((d) => d.used <= d.slots && d.down + d.up <= d.capacity));
  }
  const r = make({ topology: '3-Tier', pods: 2, reserve: 10, up: 800, back: 1600, expansion: 20 });
  assert.ok(r.stats.core > 0);
  assert.ok(r.expansion!.nodes > r.stats.nodes);
  assert.equal(r.topology.devices.find((d) => d.role === 'Leaf')!.reserved, 7);
  assert.ok(r.topology.devices.every((d) => d.used <= d.slots));
});
test('XLSX round trip and formula rejection', async () => {
  const p = project('Custom Architecture');
  p.config.quantity = 32;
  const r = calculateFabric(p);
  const file = new File([new Uint8Array(await workbook(r, p))], 'demo.xlsx');
  const result = await readAudit(file, r);
  assert.ok(
    !result.findings.some((f) => f.level === 'Critical'),
    JSON.stringify(result.findings.slice(0, 5)),
  );
  assert.equal(result.rows, r.edges.length + r.bom.length);
  const { default: Excel } = await import('exceljs');
  const book = new Excel.Workbook();
  book.addWorksheet('Sheet').getCell('A1').value = { formula: 'SUM(1,2)', result: 3 };
  await assert.rejects(
    readAudit(new File([new Uint8Array(await book.xlsx.writeBuffer())], 'bad.xlsx'), r),
    /formula/,
  );
});
test('Custom link routes, same-device swaps and stale ports', () => {
  const p = project();
  p.patches = [{ link: 1, side: 'b', device: ref.edges[0].b.device.id, swap: 2, meters: 9 }];
  const r = calculateFabric(parseProject(serialize(p)));
  assert.equal(r.cables[0].length, 10);
  assert.equal(r.cables[1].length, 30);
  assert.equal(portId(r.edges[0].b), portId(ref.edges[1].b));
  assert.equal(r.status, 'PENDING_VERIFICATION');
  assert.equal(r.label, 'Modified Reference Design');
  p.patches[0].swap = 1000;
  assert.equal(calculateFabric(p).status, 'INVALID');
});
test('Mixed media respect cage groups and full units', () => {
  const p = change(project(), 'media', 'Mixed');
  const r = calculateFabric(p);
  assert.notEqual(r.status, 'INVALID');
  assert.equal(r.cables.filter((c) => c.medium === 'Optical').length, 6144);
  assert.ok(
    r.modules.every((m) =>
      m.links.every((id) => r.cables[Number(id.slice(4)) - 1].medium === 'Optical'),
    ),
  );
});
