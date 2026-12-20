import hardware from '../data/switches.json' with { type: 'json' };
import profiles from '../data/gpus.json' with { type: 'json' };
import templates from '../data/presets.json' with { type: 'json' };
import defaults from '../data/defaults.json' with { type: 'json' };
import optics from '../data/optics.json' with { type: 'json' };
export { optics, profiles, templates };
export const version = { engine: '2.0.0', hardware: hardware.version, rules: '2.0.0', preset: '2.0.0' };
export const source =
  'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300/latest/';
export const references = [
  ['NVIDIA DGX B300 DC Busbar · Table 7 (2025-11-19)', source + 'components.html'],
  ['NVIDIA · Network Fabrics', source + 'network-fabrics.html'],
  [
    'DGX H100 / H200 · cluster ports',
    'https://docs.nvidia.com/dgx/dgxh100-user-guide/introduction-to-dgxh100.html',
  ],
  [
    'DGX B200 · cluster ports',
    'https://docs.nvidia.com/dgx/dgxb200-user-guide/introduction-to-dgxb200.html',
  ],
  [
    'NVL72 · node configurations',
    'https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/appendix-node-configurations',
  ],
  ['Vera Rubin · networking', 'https://docs.nvidia.com/dccpu/vera-mn-perf-tuning-guide/networking.html'],
  [
    'NVIDIA Q34xx · XDR interfaces',
    'https://docs.nvidia.com/nvidia-q32xx-and-q34xx-xdr-800gb-s-infiniband-switch-systems-user-manual.pdf',
  ],
  [
    'NVIDIA MMS4A00 · twin DR4',
    'https://docs.nvidia.com/networking/display/nvidia-mms4a00-1600gbps-2xdr4-twin-port-osfp-2xmpo-1310nm-single-mode-transceiver-up-to-500m.pdf',
  ],
  [
    'NVIDIA · MPO cable data',
    'https://docs.nvidia.com/networking/display/nvidia-connectx-8-supernic-firmware-release-notes-v40-46-1006.1006.pdf#page=22',
  ],
];
export type Switch = {
  protocol: string;
  slots: number;
  ports: Record<number, number>;
  kind: string;
  vendor?: string;
  skuByPreset?: Record<string, string>;
};
export const library: Record<string, Switch> = hardware.switches;
export const base = defaults;
export type Config = typeof base;
export type Key = keyof Config;
export type Overrides = Record<
  string,
  { price?: number; watts?: number; peak?: number; rate?: number; count?: number; min?: number }
>;
export type Patch = {
  link: number;
  device: string;
  side: 'a' | 'b';
  swap?: number;
  meters?: number;
  all?: boolean;
};
export type Project = {
  patches?: Patch[];
  config: Config;
  custom: Key[];
  locks: Key[];
  overrides: Overrides;
  imported?: boolean;
};
export const keys = Object.keys(base) as Key[];
export const rackScalePresets = new Set<string>();
export const presets: Record<string, Partial<Config>> = Object.fromEntries(
  Object.entries(templates).map(([name, template]) => {
    const profile = profiles[template.gpu as keyof typeof profiles];
    if (!profile) throw Error('Unknown GPU profile in ' + name);
    const { rackScale, ...node } = profile;
    if (rackScale) rackScalePresets.add(name);
    for (const key of Object.keys({ ...node, ...template.settings }))
      if (!Object.hasOwn(base, key)) throw Error('Unknown field ' + key + ' in ' + name);
    return [name, { ...node, ...template.settings }];
  }),
);
const xdr = { ...base, ...presets['DGX B300 XDR'] };
export function switchFor(protocol: string, rate: number) {
  const models: Record<number, string> = hardware.auto[protocol === 'InfiniBand' ? 'IB' : 'Ethernet'];
  return models[rate] ?? 'Custom';
}
export function project(preset = base.preset): Project {
  if (!Object.hasOwn(presets, preset)) throw Error('Unknown platform');
  return { config: { ...base, ...presets[preset], preset }, custom: [], locks: [], overrides: {} };
}
export function change(p: Project, key: Key, value: Config[Key]): Project {
  if (p.locks.includes(key)) return p;
  if (key === 'preset') {
    const config = project(String(value)).config;
    for (const k of [...p.custom, ...p.locks])
      if (k !== 'preset') Object.assign(config, { [k]: p.config[k] });
    return { ...p, config };
  }
  const config = { ...p.config, [key]: value };
  const fill = (k: Key, v: Config[Key]) => {
    if (!p.custom.includes(k) && !p.locks.includes(k)) Object.assign(config, { [k]: v });
  };
  if (key === 'unit') {
    const requested =
      p.config.quantity *
      (p.config.unit === 'GPUs'
        ? 1
        : p.config.gpus * (p.config.unit === 'Racks' ? p.config.density : 1));
    const per = value === 'GPUs' ? 1 : config.gpus * (value === 'Racks' ? config.density : 1);
    if (!p.locks.includes('quantity')) config.quantity = Math.ceil(requested / per);
  }
  if (key === 'protocol') {
    const ib = value === 'InfiniBand';
    if (p.config.preset.startsWith('DGX B300')) {
      const next = ib ? xdr : base;
      for (const k of [
        'down',
        'up',
        'back',
        'ports',
        'hostGroup',
        'planes',
        'pmd',
        'upPmd',
        'attenuation',
      ] as const)
        fill(k, next[k]);
    }
    for (const k of ['leaf', 'spine', 'core'] as const) fill(k, switchFor(config.protocol, config.down));
  }
  if (key === 'down' || key === 'up' || key === 'back')
    fill(key === 'down' ? 'pmd' : key === 'up' ? 'upPmd' : 'corePmd', 'Auto');
  if (key === 'media')
    fill('access', value === 'Optical' ? 30 : value === 'DAC' || value === 'Mixed' ? 3 : 5);
  return { ...p, config, custom: [...new Set([...p.custom, key])] };
}
export const speeds = Object.keys(optics.auto).map(Number);
const pmds = ['Auto', ...Object.keys(optics.pmds)];
export const options: Partial<Record<Key, (number | string)[]>> = {
  preset: Object.keys(presets),
  unit: ['GPUs', 'Nodes', 'Racks'],
  protocol: ['Spectrum-X', 'InfiniBand', 'RoCEv2', 'Ethernet', 'Custom'],
  topology: ['2-Tier', '3-Tier'],
  provision: ['Full', 'Active Only'],
  media: ['Optical', 'DAC', 'AEC', 'AOC', 'Mixed'],
  hostGroup: [1, 2, 4],
  group: [1, 2, 4],
  leaf: [...Object.keys(library), 'Custom', 'Custom CPO'],
  spine: [...Object.keys(library), 'Custom', 'Custom CPO'],
  core: [...Object.keys(library), 'Custom', 'Custom CPO'],
  down: speeds,
  up: speeds,
  back: speeds,
  pmd: pmds,
  upPmd: pmds,
  corePmd: pmds,
  fiber: ['Auto', 'OS2', 'OM3', 'OM4', 'OM5'],
  connector: ['Auto', 'MPO-12', 'MPO-16', 'LC', 'MMC-16'],
  polish: ['Auto', 'APC', 'UPC'],
  polarity: ['A', 'B', 'C', 'Custom'],
  form: ['OSFP', 'QSFP-DD'],
  thermal: ['Auto', 'Flat', 'Finned'],
  fec: ['Auto', 'RS', 'None'],
  peerFec: ['Auto', 'RS', 'None'],
  lane: [0, 50, 100, 200],
  peerLane: [0, 50, 100, 200],
};
export const range: Partial<Record<Key, number[]>> = {
  quantity: [1, 100000],
  gpus: [1, 256],
  density: [1, 128],
  ports: [1, 128],
  cages: [1, 128],
  nics: [1, 128],
  planes: [1, 16],
  rails: [1, 128],
  pods: [0, 512],
  ratio: [1, 100, 0.01],
  reserve: [0, 95],
  expansion: [0, 500],
  radix: [2, 1024],
  redundancy: [1, 64],
  spare: [0, 100, 0.01],
  moduleSpare: [-1, 100, 0.01],
  cableSpare: [-1, 100, 0.01],
  switchSpare: [-1, 100, 0.01],
  dac: [0, 100],
  aec: [0, 100],
  aoc: [0, 100],
  slack: [0, 100],
  access: [0.1, 10000, 0.1],
  trunk: [0.1, 10000, 0.1],
  backbone: [0.1, 10000, 0.1],
  strands: [0, 144],
  panels: [0, 10],
  storage: [0, 16],
  management: [0, 16],
  hours: [1, 8784],
  pue: [1, 5, 0.01],
  electricity: [-1, 1000, 0.001],
  years: [1, 100],
  attenuation: [0, 100, 0.01],
  loss: [0, 100, 0.01],
  other: [0, 100, 0.01],
  budget: [0, 100, 0.01],
  margin: [0, 100, 0.01],
};
export function validate(c: Config) {
  for (const k of keys) {
    const v = c[k],
      [min, max, step = 1] = range[k] ?? [0, 1e10];
    if (
      typeof v !== typeof base[k] ||
      (options[k] && !options[k]!.includes(v)) ||
      (typeof v === 'number' &&
        (!Number.isFinite(v) || v < min || v > max || (step === 1 && !Number.isInteger(v)))) ||
      (k === 'currency' && !/^[A-Za-z]{3,8}$/.test(c.currency))
    )
      throw Error(
        'Check ' +
          k +
          ' · ' +
          (options[k]?.join(', ') ?? (k === 'currency' ? '3–8 letters' : min + ' to ' + max)),
      );
  }
}
export function parseProject(raw: string): Project {
  const o = JSON.parse(raw);
  // Earlier V2 JSON carries the full node layout. Preserve those explicit values.
  if (
    !Object.keys(version).every(
      (k) =>
        o?.version?.[k] === version[k as keyof typeof version] ||
        (k === 'hardware' && o?.version?.hardware === '2026.12.20'),
    )
  )
    throw Error('Incompatible project version');
  const { config, custom, locks, overrides, patches = [] } = o.project;
  if (!config || !overrides || typeof overrides !== 'object' || Array.isArray(overrides))
    throw Error('Invalid project');
  if (
    !Array.isArray(patches) ||
    patches.length > 500 ||
    !patches.every(
      (x) =>
        x &&
        Number.isSafeInteger(x.link) &&
        x.link > 0 &&
        ['a', 'b'].includes(x.side) &&
        typeof x.device === 'string' &&
        /^[A-Za-z]+-[0-9]+$/.test(x.device) &&
        (x.swap == null || (Number.isSafeInteger(x.swap) && x.swap > 0)) &&
        (x.meters == null || (Number.isFinite(x.meters) && x.meters > 0 && x.meters <= 10000)) &&
        (x.all == null || typeof x.all === 'boolean'),
    )
  )
    throw Error('Invalid port edits');
  validate(config);
  if (![custom, locks].every((list) => Array.isArray(list) && list.every((k) => keys.includes(k))))
    throw Error('Invalid parameter state');
  for (const [id, values] of Object.entries(overrides)) {
    if (
      !/^[\w. /×:+-]{1,180}$/.test(id) ||
      Object.hasOwn(Object.prototype, id) ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values)
    )
      throw Error('Invalid SKU');
    for (const [k, v] of Object.entries(values))
      if (
        !['price', 'watts', 'peak', 'rate', 'min', 'count'].includes(k) ||
        typeof v !== 'number' ||
        !Number.isFinite(v) ||
        v < 0 ||
        v > 1e10 ||
        (['count', 'min'].includes(k) && !Number.isInteger(v))
      )
        throw Error('Invalid item setting');
  }
  return {
    config: Object.fromEntries(keys.map((k) => [k, config[k]])) as Config,
    custom,
    locks,
    overrides,
    patches,
    imported: true,
  };
}
export const serialize = (project: Project) => JSON.stringify({ version, project }, null, 2);
export function research(capacity: number, lane: number, waves: number, energy: number) {
  const lanes = Math.ceil(capacity / lane);
  return {
    lanes,
    strands: 2 * Math.ceil(lanes / waves),
    watts: (capacity / 1000) * energy,
    status: 'Research Model — Not for Procurement',
  };
}
