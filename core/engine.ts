import { Config, library, Project, project, version, keys, validate } from './config.js';
import { blank, Part, physical } from './physical.js';
import { generateTopology, patchPorts, Issue, Report, sizing } from './topology.js';
export type Item = Part & {
  uses: Record<string, number>;
  installed: number;
  spares: number;
  purchase: number;
  price: number | null;
  cost: number | null;
};
export const total = <T>(items: T[], fn: (v: T) => number) => items.reduce((n, x) => n + fn(x), 0);
export const draft = 'Draft — Not Validated';
function prepareFabric(p: Project, lib = library, progress = (n: number) => {}) {
  const c = p.config,
    issues: Issue[] = [],
    seen = new Set<string>();
  const report: Report = (id, message, level = 'Critical') => {
    if (!seen.has(id + message)) {
      issues.push({ id, message, level });
      seen.add(id + message);
    }
  };
  const { edges, ...topology } = generateTopology(c, report, lib);
  patchPorts(edges, p.patches ?? [], report);
  progress(30);
  const { devices, size } = topology;
  const map = new Map<string, Item>();
  const add = (part: Part, segment: string, role: string) => {
    if (!map.has(part.sku))
      map.set(part.sku, {
        ...part,
        uses: {},
        installed: 0,
        spares: 0,
        purchase: 0,
        price: null,
        cost: null,
      });
    const item = map.get(part.sku)!,
      key = segment + ' / ' + role;
    item.installed++;
    item.uses[key] = (item.uses[key] ?? 0) + 1;
  };
  const switches = devices.filter((d) => d.role !== 'Node');
  for (const d of switches)
    add(
      {
        ...blank,
        sku:
          lib[d.model]?.skuByPreset?.[c.preset] ??
          (d.model.startsWith('Custom') ? d.model + '-' + c.radix + 'x' + c.group : d.model),
        spec: d.model,
        vendor: lib[d.model]?.vendor ?? 'Generic',
      },
      d.plane ? 'Compute' : d.role,
      d.role,
    );
  const { modules, cables, paths } = physical(c, edges, report, add);
  progress(80);
  const bom = [...map.values()];
  const optics = bom.filter((b) => b.kind === 'Module'),
    wire = bom.filter((b) => b.kind === 'Cable');
  if (
    total(optics, (b) => b.installed) !== modules.length ||
    total(wire, (b) => b.installed) !== edges.length ||
    cables.length !== edges.length ||
    total(
      bom.filter((b) => b.kind === 'Switch'),
      (b) => b.installed,
    ) !== switches.length
  )
    throw Error('Failed physical inventory reconciliation');
  const count = (role: string) => switches.filter((d) => d.role === role).length;
  const counts = {
    gpus: size.installed,
    nodes: size.nodes,
    racks: size.racks,
    networkRacks: c.networkDensity ? Math.ceil(switches.length / c.networkDensity) : null,
    leaf: count('Leaf'),
    spine: count('Spine'),
    core: count('Core'),
    links: edges.length,
    opticalLinks: cables.filter((x) => x.medium === 'Optical').length,
    modules: modules.length,
  };
  const fiber = {
    active: total(cables, (b) => b.active),
    installed: total(cables, (b) => b.installed),
    connectors: total(cables, (b) => (b.active ? 2 : 0)),
    length: total(cables, (b) => b.length),
    fiberLength: total(cables, (b) => b.length * b.installed),
  };
  return { topology, edges, modules, cables, paths, bom, counts, fiber, switches, issues };
}

// Never apply overrides to the cached installation. Clearing an override
// must restore hardware defaults, including power and validation results.
function summarizePlan(p: Project, plan: ReturnType<typeof prepareFabric>) {
  const c = p.config;
  const { topology, edges, modules, cables, paths, switches } = plan;
  const { size } = topology;
  const issues = plan.issues.slice();
  const report: Report = (id, message, level = 'Critical') => issues.push({ id, message, level });
  const bom = plan.bom.map((item) => ({ ...item }));
  for (const b of bom) {
    const override = p.overrides[b.sku] ?? {};
    const group =
      b.kind === 'Module' ? c.moduleSpare : b.kind === 'Cable' ? c.cableSpare : c.switchSpare;
    const rate = override.rate ?? (group >= 0 ? group : c.spare);
    b.spares =
      override.count ?? Math.max(override.min ?? c.minimum, Math.ceil((b.installed * rate) / 100));
    b.purchase = b.installed + b.spares;
    b.typical = override.watts ?? b.typical;
    b.maximum = override.peak ?? b.maximum;
    if (b.maximum < b.typical) report('VAL-15', b.sku + ' · maximum power is below typical power.');
    if (b.kind === 'Module' && c.maxW && b.maximum > c.maxW)
      report('VAL-15', b.sku + ' exceeds the configured cage power limit.');
    b.price = override.price ?? null;
    b.cost = b.price === null ? null : b.purchase * b.price;
  }
  const optics = bom.filter((b) => b.kind === 'Module'),
    wire = bom.filter((b) => b.kind === 'Cable');
  const watts = (rows: Item[], max = false) =>
    total(rows, (b) => b.installed * (max ? b.maximum : b.typical)) / 1000;
  const typical = watts(optics) + watts(wire),
    maximum = watts(optics, true) + watts(wire, true),
    annual = typical * c.hours;
  const cpo = switches.some((d) => d.cpo);
  const energy = c.electricity < 0 || cpo ? null : annual * c.pue * c.electricity;
  const subtotal = (rows: Item[]) =>
    rows.some((b) => b.price === null) ? null : total(rows, (b) => b.cost!);
  const capex = subtotal(bom),
    optical = subtotal([...optics, ...wire]);
  const tco = (n: number) =>
    energy === null || capex === null ? null : capex + (energy + c.maintenance) * n + c.replacement;
  const power = {
    typical,
    maximum,
    modules: watts(optics),
    activeCables: watts(wire),
    annual,
    energy,
    cpo,
  };
  const cost = {
    currency: c.currency,
    capex,
    modules: subtotal(optics),
    cables: subtotal(wire),
    spares: capex === null ? null : total(bom, (b) => b.price! * b.spares),
    perGPU: optical === null ? null : optical / size.installed,
    perNode: optical === null ? null : optical / size.nodes,
    perRack: optical === null ? null : optical / size.racks,
    tco3: tco(3),
    tco5: tco(5),
    lifetime: tco(c.years),
  };
  const stats = {
    ...plan.counts,
    spares: total(optics, (b) => b.spares),
    purchase: total(optics, (b) => b.purchase),
    cables: cables.length,
    cablePurchase: total(wire, (b) => b.purchase),
    ...plan.fiber,
    spareLength: total(wire, (b) => b.spares * b.length),
    bandwidth: (topology.endpoints * c.down) / 1000,
    perGPU: (topology.endpoints * c.down) / size.installed,
    typical,
    capex,
    tco5: cost.tco5,
  };
  const assumptions = [
    'Scope includes scale-out switches and interconnects. Compute hardware and NVLink are excluded from cost.',
    'Port assignments are engineering derivations. Validate rack placement, routing, cable stock and polarity before ordering.',
    'Power is estimated for installed optics and active cables. Switch chassis, cooling and spare stock are excluded.',
    'Basic insertion loss only. Confirm PAM4 performance, minimum reach, receiver overload, OMA and TDECQ with vendor data.',
    'Storage ' +
      (c.storage ? 'and dedicated adapters modeled to access switches only' : 'excluded') +
      ' · Management ' +
      (c.management ? 'access only' : 'excluded') +
      '.',
    'Rack density, non-reference parts, link budgets, PUE and lifetime are editable planning assumptions.',
  ];
  if (cpo)
    assumptions.push('CPO engine and ELS power are unknown. Power is partial. TCO is unavailable.');
  if (c.media !== 'Optical')
    assumptions.push(
      'Integrated cables count one assembly per link. Confirm split harnesses and routing with the vendor.',
    );
  if (c.panels)
    assumptions.push(
      'Panel losses included. Patch cords, adapters and cassettes require a separate site takeoff.',
    );
  report('VAL-18', 'Confirm firmware, port groups, CMIS and host electrical modes.', 'Pending');
  report('VAL-19', 'Verify negotiated FEC and lane mapping.', 'Pending');
  report('VAL-20', 'No device-level interoperability test evidence supplied.', 'Pending');
  const status = issues.some((x) => x.level === 'Critical') ? 'INVALID' : 'PENDING_VERIFICATION';
  const baseline = project().config;
  const label =
    c.preset !== baseline.preset
      ? 'Engineering Template'
      : p.patches?.length ||
          keys.some(
            (k) =>
              ![
                'spare',
                'moduleSpare',
                'switchSpare',
                'cableSpare',
                'electricity',
                'currency',
                'hours',
                'years',
                'pue',
                'replacement',
                'maintenance',
                'minimum',
                'expansion',
              ].includes(k) && baseline[k] !== c[k],
          )
        ? 'Modified Reference Design'
        : 'NVIDIA Reference Design';
  const expansion = c.expansion
    ? sizing({ ...c, quantity: Math.ceil(c.quantity * (1 + c.expansion / 100)) })
    : null;
  return {
    version,
    config: c,
    topology,
    edges,
    modules,
    cables,
    bom,
    stats,
    power,
    cost,
    assumptions,
    issues,
    status,
    paths,
    label,
    expansion,
  };
}

export function calculateFabric(p: Project, lib = library, progress = (n: number) => {}) {
  return summarizePlan(p, prepareFabric(p, lib, progress));
}

// New fields require a full rebuild unless explicitly reviewed here.
// Port edits are order-sensitive. Retain just the current physical graph.
const summaryOnly = new Set<keyof Config>([
  'spare',
  'moduleSpare',
  'switchSpare',
  'cableSpare',
  'minimum',
  'electricity',
  'currency',
  'hours',
  'years',
  'pue',
  'replacement',
  'maintenance',
  'expansion',
  'maxW',
]);
const physicalKeys = keys.filter((k) => !summaryOnly.has(k));
export function createCalculationSession() {
  let cached: { key: string; plan: ReturnType<typeof prepareFabric> } | undefined;
  return (p: Project, progress?: (n: number) => void) => {
    validate(p.config);
    const key = JSON.stringify([physicalKeys.map((k) => p.config[k]), p.patches ?? []]);
    if (cached?.key !== key) {
      cached = undefined;
      cached = { key, plan: prepareFabric(p, library, progress) };
    }
    return summarizePlan(p, cached.plan);
  };
}
export type Result = ReturnType<typeof calculateFabric>;
export const metrics = {
  gpus: 'Installed GPUs',
  nodes: 'Compute nodes',
  racks: 'Compute racks',
  networkRacks: 'Network racks',
  leaf: 'Leaf switches',
  spine: 'Spine switches',
  core: 'Core switches',
  links: 'Logical links',
  opticalLinks: 'Optical links',
  modules: 'Physical transceivers',
  spares: 'Spare transceivers',
  purchase: 'Transceivers to buy',
  cables: 'Cable assemblies',
  cablePurchase: 'Cables to buy',
  active: 'Active strands',
  installed: 'Installed strands',
  connectors: 'Connectors',
  length: 'Cable length (m)',
  fiberLength: 'Fiber length (m)',
  spareLength: 'Spare length (m)',
  bandwidth: 'Bandwidth (Tb/s)',
  perGPU: 'Gb/s per GPU',
  typical: 'Estimated power (kW)',
  capex: 'CAPEX',
  tco5: '5-year TCO',
};
export type Metric = keyof typeof metrics;
export const scope = (c: Config) =>
  [
    c.preset,
    c.protocol,
    c.topology,
    c.planes + ' planes',
    c.rails + ' rails',
    c.ratio + ':1',
    c.media,
    'min ' + c.redundancy + ' paths',
    'storage ' + c.storage,
    'management ' + c.management,
    c.currency,
  ].join(' · ');
export type Snapshot = Pick<Result, 'config' | 'stats' | 'assumptions' | 'status'>;
export function compare(a: Snapshot, b: Snapshot) {
  return (Object.keys(metrics) as Metric[]).map((k) => {
    const x = a.stats[k],
      y = b.stats[k];
    return [
      metrics[k],
      x,
      y,
      x === null ||
      y === null ||
      (['capex', 'tco5'].includes(k) && a.config.currency !== b.config.currency)
        ? null
        : y - x,
    ];
  });
}
