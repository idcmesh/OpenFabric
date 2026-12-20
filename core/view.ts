import { Result } from './engine.js';
import { benchmark } from './reference.js';
function groupLinks(r: Result) {
  const { edges, modules, topology } = r;
  const devices = topology.devices.filter((d) => d.role !== 'Node');
  const groups: Record<string, { links: number; modules: number }> = {};
  const increment = (key: string, type: 'links' | 'modules') => {
    groups[key] ??= { links: 0, modules: 0 };
    groups[key][type]++;
  };
  for (const e of edges) increment([e.plane, e.pod, e.segment].join('/'), 'links');
  for (const m of modules) {
    const e = edges[Number(m.links[0].slice(4)) - 1];
    increment([e.plane, e.pod, m.segment, m.role].join('/'), 'modules');
  }
  return { groups, topology: { ...topology, devices } };
}
const grouped = new WeakMap<Result['topology'], ReturnType<typeof groupLinks>>();
export function summarize(r: Result) {
  const { edges, modules, cables, topology, ...rest } = r;
  let data = grouped.get(topology);
  if (!data) {
    data = groupLinks(r);
    grouped.set(topology, data);
  }
  return { ...rest, ...data, benchmark: benchmark(r) };
}
export type View = ReturnType<typeof summarize>;
