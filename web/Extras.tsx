import { useState } from 'react';
import { optics, research, version, Project } from '../core/config';

import { shareHash, fmt } from './local';
export function Lab() {
  const [speed, s] = useState(optics.research.rates.at(-1)!),
    [lane, l] = useState(optics.research.lane),
    [waves, w] = useState(optics.research.waves),
    [energy, e] = useState(optics.research.energy),
    [dir, d] = useState(1),
    [type, t] = useState('CPO'),
    [els, setEls] = useState(0);
  const r = research(speed, lane, waves, energy);
  return (
    <div className="of-card of-pad of-stack">
      <h2>Future Architecture Lab</h2>
      <strong className="of-warn">{r.status}</strong>
      <div className="of-fields">
        <label>
          Technology
          <select value={type} onChange={(x) => t(x.target.value)}>
            <option>CPO</option>
            <option>Pluggable</option>
            <option>Optical engine</option>
          </select>
        </label>
        <label>
          One-way capacity
          <select value={speed} onChange={(x) => s(+x.target.value)}>
            {optics.research.rates.map((rate) => (
              <option key={rate} value={rate}>
                {rate / 1000}T
              </option>
            ))}
          </select>
        </label>
        <label>
          Lane (Gb/s)
          <select value={lane} onChange={(x) => l(+x.target.value)}>
            <option>200</option>
            <option>400</option>
          </select>
        </label>
        <label>
          Wavelengths / fiber
          <select value={waves} onChange={(x) => w(+x.target.value)}>
            {[1, 2, 4, 8, 16].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Energy (pJ/bit)
          <input
            type="number"
            min="0"
            step=".1"
            value={energy}
            onChange={(x) => e(Math.max(0, +x.target.value))}
          />
        </label>
        <label>
          Energy basis
          <select value={dir} onChange={(x) => d(+x.target.value)}>
            <option value={1}>One-way</option>
            <option value={2}>Bidirectional</option>
          </select>
        </label>
        <label>
          External laser (W)
          <input
            type="number"
            min="0"
            value={els}
            onChange={(x) => setEls(Math.max(0, +x.target.value))}
          />
        </label>
      </div>
      <h2>
        {type} · {r.lanes} lanes · {r.strands} strands · {fmt(r.watts * dir + els)} W
      </h2>
      <p>
        Illustrative inputs only. Energy includes DSP, drivers and receivers. Laser power is entered
        separately. Chassis cooling is excluded. No measured test conditions are available.
      </p>
      <p>Strands = 2 × ceil(lanes / wavelengths). Power = Tb/s × pJ/bit + external laser watts.</p>
    </div>
  );
}
export function Share({ p }: { p: Project }) {
  const [style, set] = useState('compact'),
    [msg, note] = useState('');
  const url = location.origin + location.pathname;
  const code =
    '<iframe title="GPU Fabric Planner" width="100%" height="' +
    (style === 'compact' ? 800 : 1150) +
    '" src="' +
    url +
    '?embed=' +
    style +
    shareHash(p).replaceAll('&', '&amp;') +
    '"></iframe>';
  async function copy(v: string) {
    try {
      await navigator.clipboard.writeText(v);
      note('Copied');
    } catch {
      note('Select and copy the text below.');
    }
  }
  const link = location.origin + location.pathname + shareHash(p);
  return (
    <div className="of-pad of-stack">
      <h3>Share design</h3>
      <p>
        Anyone with this link can see the network configuration and manual port edits. Prices, per-SKU
        overrides, locks and uploaded files stay local. Use project JSON for a complete handoff.
      </p>
      <input readOnly aria-label="Share link" value={link} />
      <button className="of-button" onClick={() => copy(link)}>
        Copy design link
      </button>
      <h3>Embed calculator</h3>
      <select value={style} onChange={(e) => set(e.target.value)}>
        {['compact', 'full', 'dark'].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <textarea readOnly value={code} />
      <button className="of-button" onClick={() => copy(code)}>
        Copy embed code
      </button>
      <button
        className="of-link"
        onClick={() => copy('GPU Fabric Planner v' + version.engine + ' · ' + url)}
      >
        Cite this calculator
      </button>
      <span role="status">{msg}</span>
    </div>
  );
}
