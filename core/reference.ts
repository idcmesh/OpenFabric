import { Result } from './engine.js';
// Independent acceptance fixture. Never imported by the topology or inventory engine.
export function benchmark(r: Result) {
  const { stats: s, bom } = r;
  const n = (sku: string, use: string) => bom.find((b) => b.sku === sku)?.uses[use] ?? 0;
  const sw = '980-9I510-F4NS00',
    fiber = '980-9I570-00N030',
    sn = '920-9N42F-00RI-KC0';
  const rows: [string, number, number][] = [
    ['DGX B300', 256, s.nodes],
    ['GPUs', 2048, s.gpus],
    ['Leaf · SN5600', 64, n(sn, 'Compute / Leaf')],
    ['Spine · SN5600', 32, n(sn, 'Compute / Spine')],
    ['DGX · 980-9I51A-00NS00', 2048, n('980-9I51A-00NS00', 'Access / Node')],
    ['Leaf → DGX · ' + sw, 2048, n(sw, 'Access / Leaf')],
    ['Leaf ↔ spine · ' + sw, 4096, n(sw, 'Trunk / Leaf') + n(sw, 'Trunk / Spine')],
    ['DGX cable · ' + fiber, 4096, n(fiber, 'Access / Path')],
    ['Spine cable · ' + fiber, 4096, n(fiber, 'Trunk / Path')],
    ['Physical modules', 8192, s.modules],
    ['Cable assemblies', 8192, s.cables],
  ];
  return rows.map(([item, official, calculated]) => ({
    item,
    official,
    calculated,
    difference: calculated - official,
  }));
}
