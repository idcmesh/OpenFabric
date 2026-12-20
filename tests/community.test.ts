import assert from 'node:assert/strict';
import test from 'node:test';
import {
  serialize,
  parseProject,
  plan,
  configure,
  project,
  calculateFabric,
  shareHash,
  fromHash,
  topologySvg,
  benchmark,
  library,
  optical,
} from '../core/index';
import { optics, profiles, speeds, templates, options, version } from '../core/config';
import { initial, pages } from '../core/pages';
import { quoteUrl } from '../web/quote';

test('hardware catalogs are internally consistent', () => {
  for (const [name, preset] of Object.entries(templates)) {
    assert.ok(Object.hasOwn(profiles, preset.gpu), name);
    const c = project(name).config;
    assert.equal(c.gpus, profiles[preset.gpu as keyof typeof profiles].gpus);
    for (const k of [c.leaf, c.spine, c.core]) assert.ok(options.leaf?.includes(k));
  }
  for (const [name, s] of Object.entries(library)) {
    assert.ok(Number.isInteger(s.slots) && s.slots > 0 && s.slots <= 4096, name);
    assert.ok(['Ethernet', 'IB'].includes(s.protocol));
    for (const [rate, count] of Object.entries(s.ports)) {
      assert.ok(
        speeds.includes(+rate) && Number.isInteger(count) && count >= 1 && count * +rate <= 1600,
        name,
      );
    }
  }
  for (const [rate, allowed] of Object.entries(optics.compatible)) {
    assert.ok(allowed.includes(optical(+rate, 'Auto').pmd));
    for (const mode of allowed) {
      const spec = optical(+rate, mode);
      assert.ok(spec.reach > 0 && spec.lanes > 0 && spec.active >= 2);
      assert.equal(spec.lane * spec.lanes, +rate);
    }
  }
  assert.ok(optics.stockMeters.every((v, i, list) => v > 0 && (!i || v > list[i - 1])));
  assert.ok(
    optics.modulePowerW.every(
      (p, i, a) => p.typical > 0 && (!i || p.throughGbps > a[i - 1].throughGbps),
    ),
  );
});
test('DGX dual-port hosts, explicit previous V2 layout and Table 7 fixture', () => {
  for (const gpu of ['H100', 'H200', 'B200']) {
    const { result: r } = plan({ gpu, count: 1024 });
    assert.equal(r.modules.filter((m) => m.role === 'Node').length, 512);
    assert.equal(r.stats.modules, 2048);
  }
  const old = project('DGX H100');
  old.config.cages = 8;
  old.config.hostGroup = 1;
  const parsed = parseProject(serialize(old).replace(version.hardware, '2026.12.20'));
  assert.equal(parsed.config.cages, 8);
  assert.equal(parsed.config.hostGroup, 1);
  assert.ok(benchmark(plan().result).every((row) => row.difference === 0));
});
test('auto tiers only retries a Clos capacity failure', () => {
  const layout = { gpu: 'H100', count: 2500 };
  assert.equal(plan({ ...layout, tiers: '2' }).result.status, 'INVALID');
  const r = plan({ ...layout, tiers: 'auto' }).result;
  assert.equal(r.config.topology, '3-Tier');
  assert.notEqual(r.status, 'INVALID');
  assert.equal(plan({ gpu: 'H100', count: 64, tiers: 'auto' }).result.config.topology, '2-Tier');
  assert.throws(() => configure({ gpu: 'Bogus' }));
  assert.throws(() => configure({ rate: 6400 }));
});
test('share restores detailed physical inputs and edits while quote has a smaller allowlist', () => {
  const p = configure({ gpu: 'B300', fabric: 'roce', rate: 800, count: 64 });
  Object.assign(p.config, {
    reserve: 2,
    access: 11,
    margin: 0.22,
    electricity: 8.29,
    maintenance: 7711,
  });
  p.overrides.confidential = { price: 927.33 };
  const dev = calculateFabric(p).edges[0].a.device.id;
  p.patches = [{ link: 1, side: 'a', device: dev, meters: 22 }];
  const h = shareHash(p);
  assert.doesNotMatch(h, /price|confidential|927|electricity|7711/);
  const copy = fromHash(h);
  assert.deepEqual(calculateFabric(copy).edges, calculateFabric(p).edges);
  assert.deepEqual(calculateFabric(copy).cables, calculateFabric(p).cables);
  assert.throws(() => fromHash(h.replace(version.hardware, 'changed')));
  const url = new URL(quoteUrl(p));
  assert.equal(url.search, '?intent=pricing');
  assert.match(url.hash, /down=800/);
  assert.doesNotMatch(url.hash, /edits|price|confidential|margin|access|electricity/);
  assert.match(topologySvg(calculateFabric(copy)), /64 GPUs/);
});

test('example projects are valid and CLI customizations persist across imports', () => {
  for (const name of Object.keys(pages)) {
    const p = initial(name);
    assert.notEqual(calculateFabric(p).status, 'INVALID', name);
    assert.deepEqual(parseProject(serialize(p)).config, p.config);
  }
  const customized = configure({ gpu: 'H100', count: 42, spare: 7 });
  const saved = parseProject(serialize(customized));
  assert.ok(saved.custom.includes('quantity') && saved.custom.includes('spare'));
});

test('README calculator links reproduce the advertised inventories', async () => {
  const { readFileSync } = await import('node:fs');
  const tool = 'https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator';
  const doc = readFileSync('README.md', 'utf8');
  assert.ok(doc.includes('](' + tool + ')'));
  const examples = [...doc.matchAll(/\]\((https:\/\/idcmesh\.com\/tools\/[^)]+#rules=[^)]+)\)/g)];
  const designs = examples.map(([, href]) => {
    const url = new URL(href);
    assert.equal(url.origin + url.pathname + url.search, tool);
    const r = calculateFabric(fromHash(url.hash));
    assert.notEqual(r.status, 'INVALID');
    return [r.config.preset, r.stats.gpus, r.stats.modules, r.stats.spares, r.stats.purchase];
  });
  assert.deepEqual(designs, [
    ['DGX B300 Spectrum-X', 2048, 8192, 411, 8603],
    ['DGX B300 Spectrum-X', 2048, 8192, 0, 8192],
    ['DGX B300 XDR', 1024, 2688, 136, 2824],
  ]);
});
