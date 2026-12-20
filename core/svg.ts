import type { Result } from './engine.js';
const label = (v: string | number) =>
  String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
export function topologySvg(r: Result) {
  const c = r.config,
    s = r.stats;
  const layers = [
    { name: 'Compute', model: c.preset, n: s.nodes, rate: c.down, segment: 'Access' },
    { name: 'Leaf', model: c.leaf, n: s.leaf, rate: c.up, segment: 'Trunk' },
    { name: 'Spine', model: c.spine, n: s.spine, rate: c.back, segment: 'Backbone' },
    ...(c.topology === '3-Tier'
      ? [{ name: 'Core', model: c.core, n: s.core, rate: 0, segment: '' }]
      : []),
  ];
  const counts = new Map<string, number>();
  for (const edge of r.edges) counts.set(edge.segment, (counts.get(edge.segment) ?? 0) + 1);
  const cyan = '#65e5df',
    white = '#f4f9ff',
    muted = '#a3b9d3';
  const text = (
    x: number,
    y: number,
    v: string | number,
    size = 16,
    color = white,
    weight = 500,
    anchor = 'start',
  ) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" fill="' +
    color +
    '" font-weight="' +
    weight +
    '" text-anchor="' +
    anchor +
    '" font-size="' +
    size +
    '">' +
    label(v) +
    '</text>';
  const center = (x: number, y: number, v: string, size = 16, fill = white, weight = 500) =>
    text(x, y, v, size, fill, weight, 'middle');
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 562" width="1200" height="562" role="img" aria-labelledby="title desc"><title id="title">GPU Fabric Planner · ' +
    label(c.preset) +
    '</title><desc id="desc">Schematic scale-out network. Lines represent groups of connections. Quantities include installed equipment only.</desc><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#101e3a"/><stop offset="1" stop-color="#071721"/></linearGradient><pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".95" fill="#7ca9ca" opacity=".16"/></pattern></defs><rect width="1200" height="562" rx="20" fill="url(#bg)"/><rect width="1200" height="562" rx="20" fill="url(#dots)"/><g font-family="Inter, Helvetica, Arial, sans-serif">';
  svg += text(
    48,
    48,
    'GPU FABRIC PLANNER     /     ' + c.topology.toUpperCase() + ' CLOS',
    15,
    cyan,
    700,
  );
  svg += text(48, 102, fmt(s.gpus) + ' GPUs   ·   ' + c.preset, 38, white, 700);
  svg += text(
    1150,
    48,
    r.status === 'INVALID' ? 'INVALID DRAFT' : 'DRAFT   /   REVIEW REQUIRED',
    14,
    r.status === 'INVALID' ? '#ff937a' : muted,
    600,
    'end',
  );
  svg += text(
    1150,
    96,
    c.protocol + '    /    ' + c.planes + ' plane(s)    /    ' + c.rails + ' rails',
    19,
    white,
    600,
    'end',
  );
  const step = 940 / (layers.length - 1);
  for (const [i, l] of layers.entries()) {
    const x = 130 + i * step;
    if (i < layers.length - 1) {
      const mid = x + step / 2;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          svg +=
            '<path d="M' +
            (x + 68) +
            ' ' +
            (256 + a * 36) +
            ' C' +
            mid +
            ' ' +
            (256 + a * 36) +
            ' ' +
            mid +
            ' ' +
            (256 + b * 36) +
            ' ' +
            (x + step - 68) +
            ' ' +
            (256 + b * 36) +
            '" fill="none" stroke="' +
            (i % 2 ? '#82b4fc' : cyan) +
            '" stroke-width="1.6" opacity=".64"/>';
        }
      svg += center(mid, 184, fmt(counts.get(l.segment) ?? 0) + ' × ' + l.rate + 'G', 16, cyan, 600);
      svg += center(mid, 339, l.segment, 15, muted);
    }
    svg += center(x, 164, fmt(l.n) + ' ' + l.name, 21, white, 700);
    for (let k = -1; k <= 1; k++) {
      const y = 242 + 36 * k;
      svg +=
        '<rect x="' +
        (x - 70) +
        '" y="' +
        y +
        '" width="140" height="28" rx="5" fill="#182e4b" stroke="#4a6789"/>';
      for (let j = 0; j < (i ? 12 : 8); j++)
        svg +=
          '<rect x="' +
          (x - 57 + j * (i ? 10 : 15)) +
          '" y="' +
          (y + 9) +
          '" width="' +
          (i ? 6 : 10) +
          '" height="10" rx="1" fill="' +
          (i ? '#77b7ff' : cyan) +
          '"/>';
    }
    svg += center(x, 363, l.model, 15, muted);
  }
  svg += '<path stroke="#32455b" d="M48 398 H1152"/>';
  for (const [i, [name, n]] of [
    ['Logical links', fmt(s.links)],
    ['Transceivers', fmt(s.modules)],
    ['Installed strands', fmt(s.installed)],
    ['Optics + cables', fmt(s.typical) + ' kW'],
  ].entries()) {
    svg += text(48 + 286 * i, 442, name, 15, muted) + text(48 + 286 * i, 484, n, 32, white, 700);
  }
  return (
    svg +
    text(
      48,
      532,
      'Schematic only    /    ' +
        fmt(s.racks) +
        ' compute racks    /    ' +
        c.spare +
        '% default spares excluded    /    ' +
        (r.power.cpo ? 'CPO power incomplete' : 'Switch chassis excluded'),
      14,
      muted,
    ) +
    '</g></svg>'
  );
}
