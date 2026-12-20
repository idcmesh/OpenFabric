import { keys, Project, version, references, Key, project } from './config.js';
import { compare, draft, metrics, Metric, Result, Snapshot, scope } from './engine.js';
import { End } from './topology.js';
export type Cell = number | string | null;
export const headings = [
  'Link ID',
  'Fabric',
  'Plane',
  'Rail',
  'Pod',
  'Segment',
  'Source Device',
  'Source Port',
  'Source Module',
  'Destination Device',
  'Destination Port',
  'Destination Module',
  'Speed G',
  'Cable ID',
  'Connector',
  'Length m',
  'Validation',
  'Source NIC',
  'Source SKU',
  'Destination SKU',
  'Cable SKU',
  'Source lanes',
  'Destination lanes',
];
export function row(r: Result, i: number): Cell[] {
  const e = r.edges[i],
    c = r.cables[i],
    a = e.a,
    b = e.b;
  const port = (x: End) => x.cage + '/' + x.side;
  const mod = (x: End) => r.modules[Number(x.module.slice(4)) - 1];
  const name = (x: End) => x.module || (x.device.cpo ? 'CPO' : c.medium);
  const lanes = (x: End) => {
    const m = mod(x);
    if (!m) return '';
    const n = m.lanes.length / m.ports.length,
      j = m.ports.indexOf(x.side) * n;
    return m.lanes.slice(j, j + n).join(' ');
  };
  return [
    e.id,
    e.plane ? 'Compute' : e.segment,
    e.plane,
    e.rail,
    e.pod,
    e.segment,
    a.device.id,
    port(a),
    name(a),
    b.device.id,
    port(b),
    name(b),
    e.speed,
    c.id,
    c.connector,
    c.length,
    draft + ' · ' + r.status,
    a.nic || '',
    mod(a)?.sku ?? '',
    mod(b)?.sku ?? '',
    c.sku,
    lanes(a),
    lanes(b),
  ];
}
export const bomHeader = [
  'Part Number',
  'Kind',
  'Specification',
  'Installed Qty',
  'Spare Qty',
  'Purchase Qty',
  'Network Segment / Role',
  'Vendor',
  'Form Factor',
  'Capacity G',
  'Ports',
  'PMD',
  'Lane G',
  'Reach m',
  'Connector',
  'Fiber',
  'Thermal',
  'Typical W',
  'Max W',
  'Unit Price',
  'Total Price',
  'Validation',
  'Evidence',
  'Item ID',
];
export function inventory(r: Result) {
  return r.bom.map((b, i) => [
    b.sku,
    b.kind,
    b.spec,
    b.installed,
    b.spares,
    b.purchase,
    Object.entries(b.uses)
      .map(([k, n]) => k + ' × ' + n)
      .join(' | '),
    b.vendor,
    b.form,
    b.speed * b.group || '',
    b.kind === 'Module' ? b.group : '',
    b.pmd,
    b.lane || '',
    b.reach || '',
    b.connector,
    b.fiber,
    b.thermal,
    b.kind === 'Switch' ? 'Excluded' : b.typical,
    b.kind === 'Switch' ? 'Excluded' : b.maximum,
    b.price ?? 'Price Required',
    b.cost ?? 'Price Required',
    draft + ' · ' + r.status,
    b.evidence,
    i + 1,
  ]);
}
export function provenance(p: Project, k: Key) {
  return p.imported
    ? 'IMPORTED'
    : p.custom.includes(k)
      ? 'USER'
      : [
            'access',
            'trunk',
            'backbone',
            'density',
            'budget',
            'margin',
            'attenuation',
            'loss',
            'pue',
            'years',
            'hours',
          ].includes(k)
        ? 'ASSUMED'
        : ['nics', 'cages', 'ports', 'gpus', 'leaf', 'spine', 'core'].includes(k)
          ? 'HARDWARE'
          : p.config[k] !== project(p.config.preset).config[k]
            ? 'DERIVED'
            : 'PRESET';
}
export const safe = (v: Cell) =>
  typeof v === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(v) ? "'" + v : v;
function csvLine(line: Cell[]) {
  return line.map((x) => '"' + String(safe(x) ?? '').replaceAll('"', '""') + '"').join(',');
}
export function csv(rows: Cell[][]) {
  return '\uFEFF' + rows.map(csvLine).join('\r\n');
}
export function mappingFile(r: Result) {
  const parts: BlobPart[] = [csv([headings])];
  for (let start = 0; start < r.edges.length; start += 512) {
    let block = '';
    for (let i = start; i < Math.min(start + 512, r.edges.length); i++)
      block += '\r\n' + csvLine(row(r, i));
    parts.push(new Blob([block]));
  }
  return new Blob(parts, { type: 'text/csv' });
}
export function sheets(r: Result, p: Project, a?: Snapshot): [string, Cell[][]][] {
  const items = inventory(r),
    vals = (o: object) =>
      Object.entries(o).map(([k, v]) => [
        k,
        v == null ? 'Input required' : typeof v === 'boolean' ? String(v) : v,
      ]);
  return [
    [
      '01 Executive Summary',
      [
        ['GPU Fabric Planner', draft],
        ['State', r.status],
        ['Model', r.label],
        ...Object.entries(r.stats).map(([k, v]) => [metrics[k as Metric], v ?? 'Input required']),
        ...vals(r.topology.size),
        ...vals(version),
      ],
    ],
    [
      '02 Configuration',
      [
        ['Parameter', 'Value', 'Source', 'Locked', 'Validation', 'Modification'],
        ...keys.map((k) => [
          k,
          p.config[k],
          provenance(p, k),
          String(p.locks.includes(k)),
          fieldStatus(p, k, r),
          p.custom.includes(k) ? 'Customized' : 'Default',
        ]),
        ...(p.patches ?? []).map((x) => ['Port edit', JSON.stringify(x), 'USER']),
        ...Object.entries(p.overrides).map(([k, v]) => [k, JSON.stringify(v), 'USER']),
      ],
    ],
    [
      '03 Network Topology',
      [
        [
          'Device',
          'Model',
          'Plane',
          'Pod',
          'Rail',
          'Down',
          'Up',
          'Used cages',
          'Available cages',
          'Reserved',
        ],
        ...r.topology.devices.map((d) => [
          d.id,
          d.model,
          d.plane,
          d.pod,
          d.rail,
          d.down,
          d.up,
          d.used,
          d.slots,
          d.reserved,
        ]),
      ],
    ],
    ['04 Switch BOM', [bomHeader, ...items.filter((x) => x[1] === 'Switch')]],
    ['05 Transceiver BOM', [bomHeader, ...items.filter((x) => x[1] === 'Module')]],
    ['06 Fiber Cable BOM', [bomHeader, ...items.filter((x) => x[1] === 'Cable')]],
    ['07 Spare Parts', [bomHeader, ...items.filter((x) => x[4])]],
    ['08 Port Mapping', [headings]],
    ['09 Power & Energy', [['Metric', 'kW / annual kWh / cost'], ...vals(r.power)]],
    ['10 Cost Estimate', [['Metric', r.cost.currency], ...vals(r.cost)]],
    [
      '11 Validation',
      [
        ['Rule', 'Level', 'Finding'],
        ...r.issues.map((x) => [x.id, x.level, x.message]),
        ...r.paths.map((x) => [x.id, 'Margin dB', x.margin]),
      ],
    ],
    ['12 Assumptions', [['Scope'], ...r.assumptions.map((x) => [x])]],
    ['13 References', [['Document', 'Source'], ...references]],
    [
      '14 Design Comparison',
      [
        ['Metric', 'Design A', 'Design B', 'Difference'],
        ...(a
          ? [
              ['Scope', scope(a.config), scope(r.config)],
              ['Status', a.status, r.status],
              ...compare(a, r),
              ...a.assumptions.map((x) => ['Assumption A', x]),
            ]
          : [['Save Design A to compare']]),
      ],
    ],
  ];
}
const fields: Record<string, Key[]> = {
  'VAL-01': ['gpus', 'cages', 'density', 'hostGroup', 'ports'],
  'VAL-02': ['radix', 'ports', 'group'],
  'VAL-03': ['ports'],
  'VAL-04': ['protocol', 'leaf', 'spine', 'core'],
  'VAL-05': ['down', 'up', 'back', 'leaf', 'spine', 'core'],
  'VAL-06': ['group', 'hostGroup'],
  'VAL-07': ['pmd', 'upPmd', 'corePmd', 'lane', 'peerLane'],
  'VAL-08': ['group', 'hostGroup', 'media', 'dac', 'aoc', 'aec'],
  'VAL-09': ['form'],
  'VAL-10': ['thermal'],
  'VAL-11': ['fiber'],
  'VAL-12': ['connector', 'polish'],
  'VAL-13': ['polarity', 'strands'],
  'VAL-14': ['access', 'trunk', 'backbone', 'budget', 'margin', 'loss', 'slack'],
  'VAL-15': ['maxW'],
  'VAL-16': ['planes', 'pods', 'radix', 'provision', 'topology'],
  'VAL-17': ['planes', 'rails', 'ports'],
  'VAL-19': ['fec', 'peerFec'],
};
export function fieldStatus(p: Project, k: Key, r?: Pick<Result, 'issues'>) {
  if (!r) return 'Unknown';
  if (r.issues.some((x) => x.level === 'Critical' && fields[x.id]?.includes(k))) return 'Conflict';
  if (
    (k === 'electricity' && p.config.electricity < 0) ||
    (k === 'networkDensity' && !p.config.networkDensity)
  )
    return 'Unknown';
  if (provenance(p, k) === 'ASSUMED') return 'Assumed';
  if (
    [
      'leaf',
      'spine',
      'core',
      'connector',
      'thermal',
      'form',
      'pmd',
      'upPmd',
      'corePmd',
      'polarity',
      'fec',
      'peerFec',
      'maxW',
      'nics',
    ].includes(k)
  )
    return 'Pending';
  return 'Valid';
}
