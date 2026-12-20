import {
  project,
  templates,
  base,
  change,
  validate,
  switchFor,
  speeds,
  keys,
  Project,
} from './config.js';
import { calculateFabric } from './engine.js';

export type PlanOptions = {
  gpu?: string;
  preset?: string;
  count?: number;
  fabric?: string;
  rate?: number;
  tiers?: 'auto' | '2' | '3';
  spare?: number;
  ratio?: number;
};
const fabrics: Record<string, string> = {
  ib: 'InfiniBand',
  infiniband: 'InfiniBand',
  roce: 'RoCEv2',
  rocev2: 'RoCEv2',
  'spectrum-x': 'Spectrum-X',
  ethernet: 'Ethernet',
};
const normalize = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '');
export function configure(opts: PlanOptions = {}): Project {
  if (opts.gpu && opts.preset) throw Error('Choose --gpu or --preset');
  const protocol = opts.fabric ? fabrics[opts.fabric.toLowerCase()] : undefined;
  if (opts.fabric !== undefined && (!protocol || typeof protocol !== 'string'))
    throw Error('Unknown fabric');
  let name = opts.preset ?? base.preset;
  if (opts.gpu !== undefined) {
    const gpu = normalize(opts.gpu);
    const match = Object.entries(templates).find(
      ([k, v]) => normalize(v.gpu) === gpu || normalize(k) === gpu,
    );
    if (!match) throw Error('Unknown GPU. Use --list to see available profiles.');
    name = match[0];
  }
  const b300 = name === 'DGX B300 Spectrum-X';
  if (b300 && protocol === 'InfiniBand') name = 'DGX B300 XDR';
  let p = project(name);
  if (protocol && p.config.protocol !== protocol) p = change(p, 'protocol', protocol);
  const c = p.config;
  if (opts.count !== undefined) c.quantity = opts.count;
  if (opts.ratio !== undefined) c.ratio = opts.ratio;
  if (opts.spare !== undefined) c.spare = opts.spare;
  if (opts.rate !== undefined && (opts.rate !== c.down || opts.rate !== c.up || opts.rate !== c.back)) {
    const rate = opts.rate;
    if (!speeds.includes(rate))
      throw Error('Select 100G, 200G, 400G, 800G or 1.6T. Use --research for future capacity.');
    c.down = c.up = c.back = rate;
    c.pmd = c.upPmd = c.corePmd = 'Auto';
    c.attenuation = 0.4;
    c.leaf = c.spine = c.core = switchFor(c.protocol, rate);
    // Explicit rate changes model a different link layout. Do not double the
    // logical port count when replacing a dual-port module with one port.
    if (c.hostGroup * rate > 1600 || (b300 && rate === 800)) {
      c.hostGroup = 1;
      c.ports = c.cages;
      c.nics = c.ports;
      c.planes = 1;
      c.rails = Math.min(c.rails, c.ports);
    }
  }
  if (opts.tiers !== undefined && !['auto', '2', '3'].includes(opts.tiers))
    throw Error('Use auto, 2 or 3 for --tiers');
  if (opts.tiers === 'auto' || opts.tiers === '2') c.topology = '2-Tier';
  if (opts.tiers === '3') c.topology = '3-Tier';
  validate(c);
  const baseline = project(c.preset).config;
  p.custom = keys.filter((key) => baseline[key] !== c[key]);
  return p;
}
export function plan(opts: PlanOptions = {}) {
  const p = configure(opts);
  const result = calculateFabric(p);
  if (opts.tiers === 'auto' && result.issues.some((x) => x.id === 'VAL-16' && x.level === 'Critical')) {
    const next = configure({ ...opts, tiers: '3' });
    return { project: next, result: calculateFabric(next) };
  }
  return { project: p, result };
}
