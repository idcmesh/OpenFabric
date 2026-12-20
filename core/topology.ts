import { rackScalePresets, Config, Patch, library, Switch, validate } from './config.js';
export type Issue = { id: string; message: string; level: 'Critical' | 'Warning' | 'Pending' };
export type Report = (id: string, message: string, level?: Issue['level']) => void;
export type Role = 'Node' | 'Leaf' | 'Spine' | 'Core' | 'Storage' | 'Management';
export type Device = {
  id: string;
  model: string;
  role: Role;
  plane: number;
  pod: number;
  rail: number;
  down: number;
  up: number;
  capacity: number;
  slots: number;
  used: number;
  reserved: number;
  cpo: boolean;
};
export type Segment = 'Access' | 'Trunk' | 'Backbone' | 'Storage' | 'Management';
export type End = {
  device: Device;
  port: number;
  cage: number;
  side: number;
  q: number;
  module: string;
  nic: number;
};
export type Edge = {
  meters?: number;
  id: string;
  segment: Segment;
  plane: number;
  rail: number;
  pod: number;
  a: End;
  b: End;
  speed: number;
};
export const bwRatio = (d: number, u: number, ds: number, us: number) => (d * ds) / (u * us);
export function split(slots: number, ratio: number, ds = 400, us = 400, dq = 1, uq = 1, min = 1) {
  // Keep different rates in separate cages, including partially occupied groups.
  for (let n = slots - 1; n >= 1; n--) {
    const down = n * dq,
      up = (slots - n) * uq;
    if (up >= min && bwRatio(down, up, ds, us) <= ratio) return { down, up };
  }
  throw Error('No feasible downlink / uplink allocation. Increase radix or reduce reservation.');
}
export function clos(leaves: number, u: number, capacity: number, min = 1) {
  const lower = Math.ceil((leaves * u) / capacity);
  for (let count = Math.max(min, lower); count <= u; count++)
    if (u % count === 0 && leaves * (u / count) <= capacity) return { lower, count, k: u / count };
  return { lower, count: 0, k: 0 };
}
export function sizing(c: Config) {
  const requested = c.quantity * (c.unit === 'GPUs' ? 1 : c.gpus * (c.unit === 'Racks' ? c.density : 1));
  const rackScale = rackScalePresets.has(c.preset);
  const unit = rackScale ? c.density : 1;
  const nodes = Math.ceil(requested / (c.gpus * unit)) * unit,
    racks = Math.ceil(nodes / c.density);
  return {
    requested,
    nodes,
    racks,
    installed: nodes * c.gpus,
    unused: nodes * c.gpus - requested,
    utilization: (100 * (((nodes - 1) % c.density) + 1)) / c.density,
  };
}
export function generateTopology(c: Config, report: Report, lib = library) {
  validate(c);
  const size = sizing(c),
    three = c.topology === '3-Tier',
    active = c.provision === 'Active Only';
  const devices: Device[] = [],
    edges: Edge[] = [];
  const endpoints = size.nodes * c.ports;
  if (endpoints + size.nodes * (c.storage + c.management) > 110000)
    throw Error(
      'This model supports up to 110,000 host endpoints. Reduce the cluster or model one pod.',
    );
  if (c.ports > c.cages * c.hostGroup)
    report('VAL-01', 'NIC cages cannot hold the selected ports. Increase cages or ports per cage.');
  if (c.ports % (c.planes * c.rails))
    report(
      'VAL-17',
      'Ports per node must divide evenly across planes and rails. Adjust planes or rails.',
    );
  if (
    c.planes > 1 &&
    c.hostGroup > 1 &&
    !(c.preset === 'DGX B300 Spectrum-X' && c.hostGroup === 2 && c.planes === 2)
  )
    report('VAL-17', 'Shared NIC cages span planes. Confirm the failure domain.', 'Pending');
  if (rackScalePresets.has(c.preset) && c.gpus * c.density !== 72)
    report('VAL-01', 'NVL72 requires 72 GPUs per rack. Restore the compute preset.');
  if (!three && c.pods > 1) report('VAL-17', 'Select three tiers to connect multiple pods.');
  function spec(name: string, ds: number, us?: number) {
    const custom = name.startsWith('Custom');
    const h: Switch = custom
      ? {
          slots: c.radix,
          ports: { [ds]: c.group, [us ?? ds]: c.group },
          kind: name === 'Custom CPO' ? 'CPO' : 'Custom',
          protocol: c.protocol,
        }
      : lib[name];
    if (!h || h.slots < 1 || h.slots > 4096) throw Error('Invalid hardware entry for ' + name);
    if (!custom && (c.protocol === 'InfiniBand') !== (h.protocol === 'IB'))
      report('VAL-04', name + ' cannot run ' + c.protocol + '. Select a matching switch.');
    const q = (rate: number) => {
      if (!h.ports[rate])
        report('VAL-05', name + ' has no modeled ' + rate + 'G mode. Change the switch or link rate.');
      return h.ports[rate] || 1;
    };
    const slots = h.slots - Math.ceil((h.slots * c.reserve) / 100);
    if (!slots) throw Error('No available interfaces after reservation.');
    return { name, slots, reserved: h.slots - slots, dq: q(ds), uq: q(us ?? ds), cpo: h.kind === 'CPO' };
  }
  const l = spec(c.leaf, c.down, c.up),
    s = spec(c.spine, c.up, three ? c.back : undefined),
    t = three ? spec(c.core, c.back) : s;
  const leaf = split(l.slots, c.ratio, c.down, c.up, l.dq, l.uq, c.redundancy);
  const spine = three
    ? split(s.slots, c.ratio, c.up, c.back, s.dq, s.uq, c.redundancy)
    : { down: s.slots * s.dq, up: 0 };
  const limit = leaf.down * spine.down;
  const podCount = three
    ? c.pods ||
      Math.max(
        1,
        Math.ceil(
          size.nodes /
            Math.max(
              1,
              Math.floor((Math.floor(spine.down / c.rails) * leaf.down * c.rails * c.planes) / c.ports),
            ),
        ),
      )
    : 1;
  if (podCount > size.nodes) throw Error('Reduce pods to the number of nodes or fewer.');
  const make = (role: Role, plane: number, pod: number, rail: number, h: typeof l, cap: number) => {
    const d: Device = {
      id: role + '-' + (devices.length + 1),
      role,
      model: h.name,
      plane,
      pod,
      rail,
      down: 0,
      up: 0,
      used: 0,
      capacity: cap,
      slots: h.slots,
      reserved: h.reserved,
      cpo: h.cpo,
    };
    devices.push(d);
    return d;
  };
  const hosts = Array.from({ length: size.nodes }, (_, i) =>
    make(
      'Node',
      0,
      Math.floor((i * podCount) / size.nodes) + 1,
      0,
      { ...l, name: c.preset, cpo: false, slots: c.cages, reserved: 0 },
      c.cages * c.hostGroup,
    ),
  );
  function end(d: Device, out: boolean, q: number, offset = 0, idx?: number): End {
    const i = idx ?? (out ? d.up : d.down);
    if (out) d.up++;
    else d.down++;
    const cage = offset + Math.floor(i / q) + 1;
    d.used = Math.max(d.used, cage);
    return {
      device: d,
      port: i + 1,
      cage,
      side: (i % q) + 1,
      q,
      module: '',
      nic: d.role === 'Node' ? Math.floor((i * c.nics) / c.ports) + 1 : 0,
    };
  }
  function connect(
    segment: Segment,
    a: End,
    b: End,
    speed: number,
    plane: number,
    rail: number,
    pod: number,
  ) {
    if (edges.length >= 350000)
      throw Error('Over 350,000 links. Select Active Only or model a smaller unit.');
    edges.push({ id: 'LNK-' + (edges.length + 1), segment, a, b, speed, plane, rail, pod });
  }
  const groups = new Map<string, { node: Device; i: number }[]>();
  for (const node of hosts)
    for (let i = 0; i < c.ports; i++) {
      const key = [(i % c.planes) + 1, node.pod, (Math.floor(i / c.planes) % c.rails) + 1].join('/');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push({ node, i });
    }
  const byPod = new Map<string, Device[]>();
  for (const [key, list] of groups) {
    const [plane, pod, rail] = key.split('/').map(Number);
    for (let n = 0; n < list.length; n += leaf.down) {
      const d = make('Leaf', plane, pod, rail, l, leaf.down + leaf.up);
      const id = plane + '/' + pod;
      if (!byPod.has(id)) byPod.set(id, []);
      byPod.get(id)!.push(d);
      for (const { node, i } of list.slice(n, n + leaf.down))
        connect(
          'Access',
          end(node, true, c.hostGroup, 0, i),
          end(d, false, l.dq),
          c.down,
          plane,
          rail,
          pod,
        );
    }
  }
  const allocations: {
    plane: number;
    pod: number;
    leaves: number;
    lower: number;
    count: number;
    k: number;
  }[] = [];
  function wire(children: Device[], core: boolean) {
    const { plane, pod } = children[0];
    const [a, b, plan, ds, us, cap] = core
      ? ([s, t, spine, c.up, c.back, t.slots * t.dq] as const)
      : ([l, s, leaf, c.down, c.up, spine.down] as const);
    const demand = children.map((d) =>
      active ? Math.max(c.redundancy, Math.ceil((d.down * ds) / (c.ratio * us))) : plan.up,
    );
    // Keep one uplink to every parent even when the final leaf is underfilled.
    if (active && children.length <= cap) {
      let required = 0;
      for (;;) {
        const next = Math.max(
          c.redundancy,
          Math.ceil(demand.reduce((n, x) => n + Math.max(x, required), 0) / cap),
        );
        if (next <= required || next > plan.up) break;
        required = next;
      }
      for (let i = 0; i < demand.length; i++) demand[i] = Math.max(required, demand[i]);
    }
    const total = demand.reduce((x, y) => x + y, 0);
    if (total + edges.length > 350000)
      throw Error('Over 350,000 links. Select Active Only or model a smaller unit.');
    const fit = clos(children.length, plan.up, cap, c.redundancy);
    const lower = Math.ceil(total / cap);
    const count = active ? Math.max(lower, c.redundancy) : fit.count;
    allocations.push({
      plane,
      pod: core ? 0 : pod,
      leaves: children.length,
      lower,
      count,
      k: active ? 0 : fit.k,
    });
    if (!count || children.length > cap || (active && demand.some((n) => n < count))) {
      report(
        'VAL-16',
        (core ? 'Core' : three ? 'Pod' : 'Two-tier') +
          ' full mesh exceeds capacity. ' +
          (three
            ? 'Increase radix or rebalance pods.'
            : 'Try three tiers, more planes or larger switches.') +
          (active ? ' Try Full provisioning.' : ''),
      );
      return [];
    }
    const parents = Array.from({ length: count }, () =>
      make(core ? 'Core' : 'Spine', plane, core ? 0 : pod, 0, b, core ? cap : cap + spine.up),
    );
    let turn = 0;
    children.forEach((d, i) => {
      for (let j = 0; j < demand[i]; j++) {
        const parent = parents[turn++ % count];
        connect(
          core ? 'Backbone' : 'Trunk',
          end(d, true, a.uq, plan.down / a.dq),
          end(parent, false, b.dq),
          us,
          plane,
          d.rail,
          d.pod,
        );
      }
    });
    return parents;
  }
  const perPlane = new Map<number, Device[]>();
  for (const list of byPod.values()) {
    const parents = wire(list, false);
    if (!perPlane.has(list[0].plane)) perPlane.set(list[0].plane, []);
    perPlane.get(list[0].plane)!.push(...parents);
  }
  if (three)
    for (const list of perPlane.values()) {
      if (!list.length) continue;
      // Core groups repeat the same spine positions in every pod. Every leaf
      // reaches every group through the full mesh within its own pod.
      const pods = new Map<number, Device[]>();
      for (const d of list) {
        if (!pods.has(d.pod)) pods.set(d.pod, []);
        pods.get(d.pod)!.push(d);
      }
      const sets = [...pods.values()];
      if (list.length <= t.slots * t.dq) wire(list, true);
      else if (sets.some((set) => set.length !== sets[0].length) || sets.length > t.slots * t.dq) {
        report(
          'VAL-16',
          'Core groups require equal spine counts per pod and a core interface per pod. Rebalance pods or increase radix.',
        );
      } else {
        const width = Math.floor((t.slots * t.dq) / sets.length);
        for (let i = 0; i < sets[0].length; i += width)
          wire(
            sets.flatMap((set) => set.slice(i, i + width)),
            true,
          );
      }
    }
  // Optional fabrics use dedicated adapters and independent access-only switches.
  for (const role of ['Storage', 'Management'] as const) {
    const qty = role === 'Storage' ? c.storage : c.management;
    if (!qty) continue;
    let sw: Device | undefined;
    for (const node of hosts)
      for (let j = 0; j < qty; j++) {
        if (!sw || sw.down === 48)
          sw = make(
            role,
            0,
            0,
            0,
            { ...l, name: role + ' 48x100G', slots: 48, reserved: 0, cpo: false },
            48,
          );
        node.capacity++;
        node.slots++;
        const a = end(node, true, 1, node.slots - 1, 0);
        a.nic = c.nics + node.slots - c.cages;
        connect(role, a, end(sw, false, 1), 100, 0, 0, node.pod);
      }
  }
  const leaves = devices.filter((d) => d.role === 'Leaf');
  const uplinks = leaves.reduce((n, d) => n + d.up, 0);
  return {
    size,
    leaf,
    spine,
    limit,
    podCount,
    devices,
    edges,
    allocations,
    endpoints,
    configured: bwRatio(leaf.down, leaf.up, c.down, c.up),
    active: uplinks ? bwRatio(endpoints, uplinks, c.down, c.up) : null,
    worst: uplinks ? leaves.reduce((m, d) => Math.max(m, bwRatio(d.down, d.up, c.down, c.up)), 0) : null,
  };
}

// Swap entire physical endpoint assignments within a device and segment.
// This preserves degree, group width, speed, pod and plane isolation.
export function patchPorts(edges: Edge[], patches: Patch[], report: Report) {
  // End swaps keep the device and segment unchanged. Index only groups
  // requested by the user and replay the edits in their original order.
  const groups = new Map<string, Edge[]>();
  for (const patch of patches) {
    const edge = edges[patch.link - 1];
    if (edge && patch.all && patch.meters)
      groups.set(patch.side + '/' + patch.device + '/' + edge.segment, []);
  }
  if (groups.size)
    for (const candidate of edges) {
      groups.get('a/' + candidate.a.device.id + '/' + candidate.segment)?.push(candidate);
      groups.get('b/' + candidate.b.device.id + '/' + candidate.segment)?.push(candidate);
    }
  for (const patch of patches) {
    const { side, device, link, swap, meters, all } = patch;
    const edge = edges[link - 1];
    const error = () =>
      report(
        'VAL-03',
        'Review edit for LNK-' +
          link +
          ' on ' +
          device +
          '. Select two ports on the same device, segment and plane, or remove the stale edit.',
      );
    if (!edge || edge[side].device.id !== device) {
      error();
      continue;
    }
    if (swap) {
      const peer = edges[swap - 1];
      if (
        !peer ||
        peer === edge ||
        edge[side].device !== peer[side].device ||
        edge.segment !== peer.segment ||
        edge.speed !== peer.speed ||
        edge.plane !== peer.plane ||
        edge[side].q !== peer[side].q ||
        (edge[side].device.role === 'Node' && edge.rail !== peer.rail)
      ) {
        error();
        continue;
      }
      const original = edge[side];
      edge[side] = peer[side];
      peer[side] = original;
    }
    if (meters) {
      if (all) {
        for (const candidate of groups.get(side + '/' + device + '/' + edge.segment)!)
          candidate.meters = meters;
      } else edge.meters = meters;
    }
  }
}
