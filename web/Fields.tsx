import { useState, useEffect } from 'react';
import {
  Undo2,
  Redo2,
  Lock,
  LockOpen,
  RotateCcw,
  SlidersHorizontal,
  Settings2,
  ArrowRight,
} from 'lucide-react';
import { Config, Key, keys, change, library, options, Project, range } from '../core/config';
import { View } from '../core/view';
import { provenance, fieldStatus } from '../core/report';
import { reset } from './local';
const labels: Record<Key, string> = {
  preset: 'GPU platform',
  unit: 'Count by',
  quantity: 'GPU quantity',
  gpus: 'GPUs / node',
  density: 'Nodes / rack',
  nics: 'NIC ASICs / node',
  cages: 'NIC cages / node',
  ports: 'Logical ports / node',
  hostGroup: 'Ports / NIC cage',
  protocol: 'Network technology',
  topology: 'Network architecture',
  planes: 'Planes',
  rails: 'Rails (1 = shared)',
  pods: 'Pods (0 = auto)',
  ratio: 'Oversubscription (:1)',
  reserve: 'Reserved cages (%)',
  expansion: 'Expansion (%)',
  provision: 'Uplink provisioning',
  redundancy: 'Minimum paths',
  leaf: 'Leaf switch',
  spine: 'Spine switch',
  core: 'Core switch',
  radix: 'Custom slots',
  group: 'Ports / custom slot',
  down: 'Server → leaf',
  up: 'Leaf → spine',
  back: 'Spine → core',
  media: 'Connectivity',
  dac: 'DAC (%)',
  aec: 'AEC (%)',
  aoc: 'AOC (%)',
  access: 'Server route (m)',
  trunk: 'Leaf route (m)',
  backbone: 'Spine route (m)',
  slack: 'Slack (%)',
  pmd: 'Access PMD',
  upPmd: 'Uplink PMD',
  corePmd: 'Core PMD',
  fiber: 'Fiber',
  connector: 'Connector',
  polish: 'Polish',
  polarity: 'MPO polarity',
  strands: 'Strands (0 = active)',
  panels: 'Patch panels',
  attenuation: 'Loss (dB/km)',
  loss: 'Loss / joint (dB)',
  other: 'Other loss (dB)',
  budget: 'Budget (dB)',
  margin: 'Reserve (dB)',
  form: 'Form factor',
  thermal: 'Module top',
  fec: 'Source FEC',
  peerFec: 'Peer FEC',
  lane: 'Lane G (0 = auto)',
  peerLane: 'Peer G (0 = auto)',
  maxW: 'Cage limit W (0 = off)',
  spare: 'Spare ratio (%)',
  moduleSpare: 'Optics (%)',
  cableSpare: 'Cables (%)',
  switchSpare: 'Switches (%)',
  minimum: 'Min. per SKU',
  hours: 'Hours / year',
  pue: 'PUE',
  electricity: 'Price / kWh',
  currency: 'Currency',
  years: 'Lifetime (years)',
  maintenance: 'Service / year',
  replacement: 'Replacements (total)',
  storage: 'Storage ports / node',
  management: 'Mgmt ports / node',
  networkDensity: 'Switches / rack',
};
const sections: [string, Key[], string?][] = [
  [
    'Compute & NIC mapping',
    [
      'preset',
      'unit',
      'quantity',
      'gpus',
      'density',
      'nics',
      'cages',
      'ports',
      'hostGroup',
      'networkDensity',
    ],
    'Logical ports already include every plane. Set switches per rack to 0 if unknown.',
  ],
  [
    'Network & topology',
    [
      'protocol',
      'topology',
      'planes',
      'rails',
      'pods',
      'ratio',
      'provision',
      'redundancy',
      'reserve',
      'expansion',
      'storage',
      'management',
    ],
    'Set storage or management ports to add a dedicated 100G access fabric.',
  ],
  [
    'Switches & port speeds',
    ['leaf', 'spine', 'core', 'radix', 'group', 'down', 'up', 'back'],
    'Custom slots and grouping apply to each custom switch. Fixed twin ports share one cage.',
  ],
  [
    'Optics & compatibility',
    ['pmd', 'upPmd', 'corePmd', 'form', 'thermal', 'lane', 'peerLane', 'maxW', 'fec', 'peerFec'],
  ],
  [
    'Cabling & routes',
    [
      'media',
      'dac',
      'aec',
      'aoc',
      'access',
      'trunk',
      'backbone',
      'slack',
      'fiber',
      'connector',
      'polish',
      'polarity',
      'strands',
    ],
    'Connectivity applies to access links. Uplinks use fiber. Mixed percentages leave the balance for optics.',
  ],
  [
    'Channel loss',
    ['panels', 'attenuation', 'loss', 'other', 'budget', 'margin'],
    'Two end joints plus two joints per panel. Includes loss only for intermediate panels.',
  ],
  [
    'Spares & cost',
    [
      'spare',
      'moduleSpare',
      'cableSpare',
      'switchSpare',
      'minimum',
      'currency',
      'electricity',
      'hours',
      'pue',
      'years',
      'maintenance',
      'replacement',
    ],
    '−1 inherits the global spare ratio or indicates a missing electricity price. Edit unit quotes in BOM.',
  ],
];
export function Numeric({
  value,
  onChange,
  min = 0,
  max = 1e10,
  step = 0.01,
  label,
  disabled,
  placeholder,
}: {
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [raw, set] = useState(String(value ?? ''));
  useEffect(() => set(String(value ?? '')), [value]);
  return (
    <input
      type="number"
      aria-label={label}
      disabled={disabled}
      min={min}
      max={max}
      step={step === 1 ? 1 : 'any'}
      inputMode={step === 1 ? 'numeric' : 'decimal'}
      placeholder={placeholder}
      value={raw}
      onChange={(e) => {
        const v = e.target.value;
        set(v);
        if (v === '') onChange(undefined);
        else if (e.target.validity.valid) onChange(Number(v));
      }}
      onBlur={() => set(String(value ?? ''))}
    />
  );
}
export function Fields({
  p,
  view,
  quick,
  set,
  engineer,
  undo,
  redo,
  locked,
}: {
  p: Project;
  view?: View;
  quick: boolean;
  set: (p: Project) => void;
  engineer: () => void;
  undo?: () => void;
  redo?: () => void;
  locked: boolean;
}) {
  const c = p.config;
  function field(k: Key) {
    if (
      !quick &&
      ((['core', 'back', 'corePmd', 'backbone', 'pods'].includes(k) && c.topology === '2-Tier') ||
        (['dac', 'aec', 'aoc'].includes(k) && c.media !== 'Mixed'))
    )
      return null;
    const [min, max, step = 1] = range[k] ?? [0, 1e10];
    const title =
      k === 'quantity'
        ? { GPUs: 'GPU quantity', Racks: 'Rack quantity', Nodes: 'Node quantity' }[c.unit]!
        : labels[k];
    const lock = p.locks.includes(k),
      custom = p.custom.includes(k),
      src = provenance(p, k),
      status = fieldStatus(p, k, view);
    const filtered = options[k]?.filter(
      (v) =>
        !['leaf', 'spine', 'core'].includes(k) ||
        !library[v] ||
        v === c[k] ||
        c.protocol === 'Custom' ||
        (library[v].protocol === 'IB') === (c.protocol === 'InfiniBand'),
    );
    const caption = (v: string | number) =>
      k === 'topology' && v === '2-Tier' && quick && view?.label === 'NVIDIA Reference Design'
        ? 'NVIDIA Reference Design'
        : k === 'topology'
          ? v + ' Clos'
          : k === 'protocol' && v === 'Spectrum-X'
            ? 'Spectrum-X Ethernet'
            : ['down', 'up', 'back'].includes(k)
              ? v === 1600
                ? '1.6T'
                : v + 'G'
              : k === 'preset' && String(v).startsWith('DGX')
                ? 'NVIDIA ' + v
                : v;
    const edit = (v: string | number) => set(change(p, k, v));
    return (
      <div key={k} className={'of-field ' + (custom ? 'of-custom ' : '') + status}>
        <div className="of-line">
          <span>{title}</span>
          {!quick && (
            <div className="of-inline">
              <button
                aria-label={'Reset ' + title}
                title="Reset field"
                disabled={lock || locked}
                onClick={() => set(reset(p, [k]))}
              >
                <RotateCcw size={12} />
              </button>
              <button
                title={lock ? 'Unlock' : 'Lock'}
                disabled={locked}
                aria-label={'Lock ' + title}
                onClick={() =>
                  set({ ...p, locks: lock ? p.locks.filter((x) => x !== k) : [...p.locks, k] })
                }
              >
                {lock ? <Lock size={13} /> : <LockOpen size={13} />}
              </button>
            </div>
          )}
        </div>
        {filtered ? (
          <select
            aria-label={title}
            disabled={lock || locked}
            value={c[k]}
            onChange={(e) => edit(typeof c[k] === 'number' ? Number(e.target.value) : e.target.value)}
          >
            {filtered.map((v) => (
              <option value={v} key={v}>
                {caption(v)}
              </option>
            ))}
          </select>
        ) : k === 'currency' ? (
          <input
            aria-label={title}
            list="of-currencies"
            value={c.currency}
            disabled={locked || lock}
            maxLength={8}
            onChange={(e) => edit(e.target.value.toUpperCase())}
          />
        ) : (
          <Numeric
            value={c[k] as number}
            label={title}
            min={min}
            max={max}
            step={step}
            disabled={lock || locked}
            onChange={(n) => {
              if (n != null) edit(n);
            }}
          />
        )}
        {!quick && (
          <small title={src + ' · ' + (lock ? 'Locked' : custom ? 'Customized' : 'Default')}>
            {src.toLowerCase()} · {lock ? 'Locked' : custom ? 'Customized' : 'Default'} · {status}
          </small>
        )}
      </div>
    );
  }
  return (
    <aside className="of-card of-input">
      <div className="of-line of-heading">
        <h2>
          <Settings2 size={18} />
          Configuration
        </h2>
        <div className="of-inline">
          <button aria-label="Undo" onClick={undo} disabled={!undo || locked}>
            <Undo2 size={16} />
          </button>
          <button aria-label="Redo" onClick={redo} disabled={!redo || locked}>
            <Redo2 size={16} />
          </button>
          <button
            aria-label="Reset to preset"
            title="Reset all unlocked fields and SKU overrides"
            disabled={locked}
            onClick={() => set(reset(p, keys))}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </div>
      {quick ? (
        <div className="of-pad of-stack">
          {(['preset', 'quantity', 'protocol', 'topology', 'media', 'spare'] as Key[]).map(field)}
          <button className="of-button of-wide" onClick={engineer}>
            <SlidersHorizontal size={15} />
            Customize Configuration
            <ArrowRight size={15} />
          </button>
        </div>
      ) : (
        <>
          <datalist id="of-currencies">
            {['USD', 'MYR', 'SGD', 'EUR'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </datalist>
          {sections.map(([title, list, help], i) => (
            <details key={title} open={i === 0 || undefined}>
              <summary>{title}</summary>
              <div className="of-pad">
                <div className="of-fields">{list.map(field)}</div>
                {help && <p>{help}</p>}
                <button className="of-link" disabled={locked} onClick={() => set(reset(p, list))}>
                  Reset section
                </button>
              </div>
            </details>
          ))}
        </>
      )}
    </aside>
  );
}
