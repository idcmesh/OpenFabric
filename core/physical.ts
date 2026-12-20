import { optics, Config } from './config.js';
import { Device, Edge, End, Report, Segment } from './topology.js';
export type Part = {
  kind: 'Switch' | 'Module' | 'Cable';
  sku: string;
  spec: string;
  vendor: string;
  form: string;
  thermal: string;
  pmd: string;
  connector: string;
  fiber: string;
  reach: number;
  lane: number;
  group: number;
  speed: number;
  length: number;
  typical: number;
  maximum: number;
  evidence: string;
};
export type Module = {
  id: string;
  device: string;
  cage: number;
  sku: string;
  ports: number[];
  planes: number[];
  links: string[];
  lanes: number[];
  segment: Segment;
  role: string;
};
export type Cable = {
  id: string;
  link: string;
  sku: string;
  length: number;
  installed: number;
  active: number;
  connector: string;
  medium: string;
  margin: number | null;
};
export const blank: Part = {
  kind: 'Switch',
  sku: '',
  spec: '',
  vendor: 'Generic',
  form: '',
  thermal: '',
  pmd: '',
  connector: '',
  fiber: '',
  reach: 0,
  lane: 0,
  group: 1,
  speed: 0,
  length: 0,
  typical: 0,
  maximum: 0,
  evidence: 'Engineering estimate',
};
export const portId = (e: End) => e.device.id + '/' + e.cage + '/' + e.side;
export function optical(speed: number, mode: string) {
  const pmd = mode === 'Auto' ? (optics.auto as Record<number, string>)[speed] : mode;
  const spec = optics.pmds[pmd as keyof typeof optics.pmds];
  if (!spec) throw Error('Unknown optical mode: ' + mode + ' at ' + speed + 'G');
  return { pmd, lane: speed / spec.lanes, ...spec };
}
export function validatePorts(seen: Set<string>, e: End, report: Report) {
  const key = portId(e);
  if (seen.has(key)) report('VAL-03', 'Port occupied twice at ' + key);
  seen.add(key);
  validateCapacity(e, report);
}
function validateCapacity(e: End, report: Report) {
  if (e.cage > e.device.slots) report('VAL-01', 'Cage capacity exceeded on ' + e.device.model);
  if (e.side > e.q || e.device.down + e.device.up > e.device.capacity)
    report('VAL-02', 'Logical ports exceed capacity on ' + e.device.model);
}
// A host cage and its peer cages form an indivisible media group.
// Allocate complete components, including host twins shared across planes.
function mixAccess(c: Config, edges: Edge[], report: Report) {
  const links = edges.filter((e) => e.segment === 'Access');
  const parent = links.map((_, i) => i),
    first = new Map<string, number>();
  function root(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  links.forEach((link, i) => {
    for (const end of [link.a, link.b]) {
      const slot = end.device.id + '/' + end.cage;
      const other = first.get(slot);
      if (other !== undefined) parent[root(i)] = root(other);
      else first.set(slot, i);
    }
  });
  const groups = new Map<number, Edge[]>();
  links.forEach((link, i) => {
    const id = root(i);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(link);
  });
  const targets = [c.dac, c.aec, c.aoc, 100 - c.dac - c.aec - c.aoc].map(
    (p) => (links.length * p) / 100,
  );
  const names = ['DAC', 'AEC', 'AOC', 'Optical'];
  const allocation = new Map<Edge, string>();
  for (const group of groups.values()) {
    const k = targets.indexOf(Math.max(...targets));
    targets[k] -= group.length;
    for (const link of group) allocation.set(link, names[k]);
  }
  if (targets.some((n) => Math.abs(n) > 0.0001))
    report(
      'VAL-08',
      'Mixed-media quantities rounded to whole cage groups. Check installed quantities in BOM.',
      'Warning',
    );
  return allocation;
}
export function physical(
  c: Config,
  edges: Edge[],
  report: Report,
  add: (part: Part, segment: string, role: string) => void,
) {
  // Same Device objects are shared by the topology. Track per-cage occupancy
  // locally instead of storing a full string key per endpoint in four maps.
  type Slot = { medium: string; used: number; optical: number; module?: Module };
  const byDevice = new Map<Device, Slot[]>();
  const modules: Module[] = [],
    cables: Cable[] = [];
  let opticalPortCount = 0;
  // Larger custom dictionaries can exceed the bitmask width.
  const widePorts = new Set<string>(),
    wideOptics = new Set<string>();
  const specs = new Map<string, Part>();
  const summaries = new Map<
    string,
    {
      part: Part;
      margin: number | null;
      active: number;
      installed: number;
      opt: ReturnType<typeof optical>;
    }
  >();
  if (c.media === 'Mixed' && c.dac + c.aoc + c.aec > 100)
    report('VAL-08', 'DAC, AEC and AOC exceed 100%. Reduce a percentage.');
  if (c.fec !== 'Auto' && c.peerFec !== 'Auto' && c.fec !== c.peerFec)
    report('VAL-19', 'Select identical FEC at both ends.');
  function cable(edge: Edge, medium: string) {
    const { segment, speed, a, b } = edge;
    const cacheKey = segment + medium + (edge.meters ? ' ' + edge.meters + 'm' : '');
    const found = summaries.get(cacheKey);
    if (found) return found;
    const access = segment === 'Access',
      trunk = segment === 'Trunk',
      back = segment === 'Backbone';
    const opt = optical(speed, access ? c.pmd : trunk ? c.upPmd : back ? c.corePmd : 'Auto');
    const integrated = medium !== 'Optical';
    const route = edge.meters ?? (trunk ? c.trunk : back ? c.backbone : c.access);
    const required = (route * (100 + c.slack)) / 100;
    const length = optics.stockMeters.find((x) => x >= required) ?? Math.ceil(required);
    const activeCable = optics.activeCables[medium as keyof typeof optics.activeCables];
    const reach = integrated ? activeCable.reach : opt.reach;
    const mmc = (e: End) => e.device.cpo && e.device.model.startsWith('SN68');
    const iface = (e: End) => (mmc(e) ? 'MMC-16' : opt.connector);
    const polish = opt.connector === 'LC' ? 'UPC' : 'APC';
    const connector = integrated
      ? medium
      : (iface(a) === iface(b) ? iface(a) : iface(a) + '/' + iface(b)) + '/' + polish;
    const fiber = integrated
      ? ''
      : c.fiber === 'Auto' || !(access || trunk || back)
        ? opt.fiber
        : c.fiber;
    const active = integrated ? 0 : opt.active,
      installed = integrated ? 0 : c.strands || active;
    const margin = integrated
      ? null
      : c.budget - ((c.attenuation * length) / 1000 + (2 + c.panels * 2) * c.loss + c.other) - c.margin;
    const check = (id: string, text: string) => report(id, segment + ' · ' + text);
    if (length > reach)
      check(
        'VAL-14',
        medium + ' ' + length + ' m exceeds ' + reach + ' m. Shorten the path or change media.',
      );
    if (integrated && (a.device.cpo || b.device.cpo)) check('VAL-08', 'CPO requires optical fiber.');
    if (!integrated) {
      if (!(optics.compatible as Record<number, string[]>)[speed]?.includes(opt.pmd))
        check('VAL-07', 'Unsupported PMD at ' + speed + 'G. Use Auto.');
      if ((c.lane || opt.lane) !== (c.peerLane || opt.lane) || (c.lane && c.lane !== opt.lane))
        check('VAL-07', 'Optical lane rates differ. Match both ends to ' + opt.lane + 'G.');
      if (fiber.startsWith('OM') !== opt.fiber.startsWith('OM'))
        check('VAL-11', 'Fiber does not match ' + opt.pmd + '. Use ' + opt.fiber + '.');
      if (c.connector !== 'Auto' && (c.connector !== iface(a) || c.connector !== iface(b)))
        check('VAL-12', 'Use ' + connector + ' for the modeled path.');
      if (c.polish !== 'Auto' && c.polish !== polish)
        check('VAL-12', 'Polish mismatch. Select ' + polish + '.');
      if (c.polarity !== 'B' && opt.connector.startsWith('MPO') && !c.panels)
        check('VAL-13', 'Direct MPO model requires Type B. Verify the TX/RX map.');
      if (installed < active)
        check('VAL-13', 'Not enough installed strands. Select at least ' + active + '.');
      if (margin! < 0)
        check(
          'VAL-14',
          'Loss exceeds budget by ' + (-margin!).toFixed(2) + ' dB. Check connectors and reach.',
        );
    }
    const known =
      !c.panels &&
      optics.cables.find(
        (part) =>
          part.connector === connector &&
          part.fiber === fiber &&
          part.length === length &&
          part.strands === installed &&
          part.polarity === c.polarity,
      );
    const sku = known
      ? known.sku
      : integrated
        ? medium + '-' + speed + 'G-' + length + 'm-' + a.q + 'x' + b.q
        : 'F-' + connector + '-' + fiber + '-' + installed + 'F-' + c.polarity + '-' + length + 'm';
    const part: Part = {
      ...blank,
      kind: 'Cable',
      sku,
      vendor: known ? known.vendor : 'Generic',
      spec: integrated
        ? speed + 'G ' + medium + ' ' + length + 'm'
        : [connector, fiber, installed + 'F', length + 'm'].join(' '),
      length,
      fiber,
      connector,
      reach,
      typical: medium === 'AEC' ? 8 : medium === 'AOC' ? 12 : 0,
      maximum: medium === 'AEC' ? 12 : medium === 'AOC' ? 18 : 0,
      evidence: known ? known.evidence : blank.evidence,
    };
    const data = { part, active, installed, margin, opt };
    summaries.set(cacheKey, data);
    return data;
  }
  const mixed = c.media === 'Mixed' ? mixAccess(c, edges, report) : null;
  for (const edge of edges) {
    const { a, b, segment, speed } = edge;
    let medium = segment === 'Access' ? c.media : 'Optical';
    if (medium === 'Mixed') medium = mixed!.get(edge)!;
    const { part, opt, margin, active, installed } = cable(edge, medium);
    const id = 'CBL-' + (cables.length + 1);
    cables.push({
      id,
      link: edge.id,
      sku: part.sku,
      medium,
      length: part.length,
      connector: part.connector,
      margin,
      active,
      installed,
    });
    add(part, segment, 'Path');
    for (const e of [a, b]) {
      const d = e.device;
      let slots = byDevice.get(d);
      if (!slots) byDevice.set(d, (slots = []));
      const slot = (slots[e.cage] ??= { medium, used: 0, optical: 0 });
      const bit = e.side <= 32 ? 1 << (e.side - 1) : 0;
      if (bit) {
        if (slot.used & bit) report('VAL-03', 'Port occupied twice at ' + portId(e));
        slot.used |= bit;
        validateCapacity(e, report);
      } else validatePorts(widePorts, e, report);
      if (slot.medium !== medium)
        report('VAL-08', 'Mixed media share one cage. Align media percentages with port groups.');
      if (medium !== 'Optical' || d.cpo) continue;
      if (bit) {
        if (!(slot.optical & bit)) opticalPortCount++;
        slot.optical |= bit;
      } else wideOptics.add(portId(e));
      const host = d.role === 'Node',
        thermal = host ? 'Flat' : 'Finned';
      if (c.form !== 'OSFP' && !d.model.startsWith('Custom'))
        report('VAL-09', 'Modeled equipment requires OSFP. Change the form factor.');
      if (c.thermal !== 'Auto' && thermal !== c.thermal)
        report(
          'VAL-10',
          'Thermal mismatch at ' + d.role + '. Select Auto for flat host and finned switch.',
        );
      if (e.q * speed > 1600)
        report('VAL-08', 'Cage capacity exceeds 1.6T. Reduce ports per cage or use Future Lab.');
      const laneRate = speed * e.q > 800 || (speed === 800 && opt.pmd === 'DR4') ? 200 : 100;
      const laneCount = Math.max(1, speed / laneRate);
      if (laneCount * e.q > 8)
        report('VAL-06', 'Electrical lane demand exceeds eight lanes per cage. Reduce the group size.');
      let m = slot.module;
      if (!m) {
        const type = segment + (e === a ? '/source' : '/destination');
        let module = specs.get(type);
        if (!module) {
          const agg = e.q * speed;
          const ref = optics.parts.find(
            (x) =>
              x.model === d.model &&
              x.form === c.form &&
              x.pmd === opt.pmd &&
              x.ports === e.q &&
              x.speed === speed &&
              (!x.protocol || x.protocol === c.protocol),
          );
          const sku = ref?.sku ?? [c.form, thermal, e.q + 'x' + speed + 'G', opt.pmd].join('-');
          const typical = (
            optics.modulePowerW.find((x) => agg <= x.throughGbps) ?? optics.modulePowerW.at(-1)!
          ).typical;
          module = {
            ...blank,
            kind: 'Module',
            sku,
            spec: agg + 'G ' + c.form + ' · ' + e.q + '×' + opt.pmd + ' · ' + thermal,
            form: c.form,
            thermal,
            group: e.q,
            speed,
            pmd: opt.pmd,
            lane: opt.lane,
            connector: opt.connector,
            fiber: opt.fiber,
            reach: opt.reach,
            typical,
            maximum: Math.ceil(typical * optics.peakFactor),
            vendor: ref?.vendor ?? 'Generic',
            evidence: ref?.evidence ?? blank.evidence,
          };
          specs.set(type, module);
        }
        add(module, segment, d.role);
        m = {
          id: 'TRX-' + (modules.length + 1),
          device: d.id,
          cage: e.cage,
          sku: module.sku,
          ports: [e.side],
          planes: [edge.plane],
          links: [edge.id],
          lanes: new Array(laneCount),
          segment,
          role: d.role,
        };
        slot.module = m;
        modules.push(m);
        for (let j = 0; j < laneCount; j++) m.lanes[j] = (e.side - 1) * laneCount + j + 1;
      } else {
        m.ports.push(e.side);
        m.links.push(edge.id);
        if (!m.planes.includes(edge.plane)) m.planes.push(edge.plane);
        for (let j = 0; j < laneCount; j++) m.lanes.push((e.side - 1) * laneCount + j + 1);
      }
      e.module = m.id;
    }
  }
  if (modules.reduce((n, m) => n + m.ports.length, 0) !== opticalPortCount + wideOptics.size)
    report('VAL-03', 'Module binding mismatch.');
  return {
    modules,
    cables,
    paths: [...summaries].map(([id, v]) => ({ id, sku: v.part.sku, margin: v.margin })),
  };
}
