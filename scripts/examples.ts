import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { plan, topologySvg, benchmark, serialize, csv, bomHeader, inventory } from '../core/index.js';
import { base, keys } from '../core/config.js';
const opts = [
  { gpu: 'H100', fabric: 'ib', rate: 400 },
  { gpu: 'B300', fabric: 'roce', rate: 800 },
  { gpu: 'Vera Rubin', fabric: 'roce', rate: 1600 },
];
const table = [
  '| GPU family | Fabric | Link | Installed GPUs | Links | Modules | Strands | Optics kW |',
  '|---|---|---:|---:|---:|---:|---:|---:|',
];
const rows = opts.map((o) => {
  const { project: p, result: r } = plan({ ...o, count: 1024, tiers: '2' });
  assert.notEqual(r.status, 'INVALID');
  const s = r.stats;
  const values = [
    o.gpu,
    r.config.protocol,
    o.rate + 'G',
    s.gpus,
    s.links,
    s.modules,
    s.installed,
    s.typical,
  ];
  table.push('| ' + values.join(' | ') + ' |');
  if (o.gpu === 'B300') {
    writeFileSync('examples/b300-roce.json', serialize(p) + '\n');
    writeFileSync('examples/b300-roce.csv', csv([bomHeader, ...inventory(r)]));
    writeFileSync('docs/fabric.svg', topologySvg(r) + '\n');
  }
  return values;
});
writeFileSync(
  'examples/comparison.csv',
  csv([
    ['GPU', 'Fabric', 'Link', 'Installed GPU', 'Links', 'Modules', 'Installed strands', 'Optics kW'],
    ...rows,
  ]),
);
const baseline = plan().result;
writeFileSync('docs/b300-reference.svg', topologySvg(baseline) + '\n');
const ref = benchmark(baseline);
assert.ok(ref.every((x) => x.difference === 0));
writeFileSync(
  'examples/table7.csv',
  csv([
    ['Item', 'Published', 'Computed', 'Difference'],
    ...ref.map((x) => [x.item, x.official, x.calculated, x.difference]),
  ]),
);
function update(path: string, lines: string[]) {
  const text = readFileSync(path, 'utf8');
  const start = '<!-- generated:start -->',
    end = '<!-- generated:end -->';
  assert.ok(text.includes(start) && text.includes(end));
  writeFileSync(
    path,
    text.slice(0, text.indexOf(start)) +
      [start, ...lines, end].join('\n') +
      text.slice(text.indexOf(end) + end.length),
  );
}
update('README.md', table);
const groups = [
  [
    'preset quantity gpus protocol topology planes leaf spine',
    '[B300 reference](#evidence) · baseline only',
  ],
  ['nics cages ports hostGroup rails down up form', '[Port model](#evidence) · derived mapping'],
  [
    'unit density pods ratio reserve expansion provision redundancy core radix group back',
    '[Clos](#clos) · layout policy',
  ],
  [
    'media dac aoc aec access trunk backbone slack pmd upPmd corePmd fiber connector polish polarity strands panels attenuation loss other budget margin thermal fec peerFec lane peerLane maxW',
    '[Optical paths](#optical-paths) · editable assumptions',
  ],
  [
    'spare moduleSpare cableSpare switchSpare minimum hours pue electricity currency years maintenance replacement',
    '[Purchasing and power](#purchasing-and-power) · user policy',
  ],
  ['storage management networkDensity', '[Scope](#scope) · optional inputs'],
];
update('docs/methodology.md', [
  '| Configuration key | Base value | Basis |',
  '|---|---|---|',
  ...keys.map((k) => {
    const matches = groups.filter(([names]) => names.split(' ').includes(k));
    assert.equal(matches.length, 1, 'Document the source of ' + k);
    return '| ' + k + ' | ' + base[k] + ' | ' + matches[0][1] + ' |';
  }),
]);
console.log(table.join('\n'));
