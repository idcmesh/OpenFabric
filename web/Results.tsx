import { useEffect, useState, useRef } from 'react';
import {
  CircleAlert,
  ArrowUpRight,
  CheckCircle2,
  Upload,
  Search,
  Download,
  FileSpreadsheet,
} from 'lucide-react';
import { Project, Patch, Overrides, references } from '../core/config';
import { compare, draft, Metric, metrics, scope, Snapshot } from '../core/engine';
import { View } from '../core/view';
import { Cell, headings } from '../core/report';
import type { Audit } from '../core/audit';
import { fmt } from './local';
import { Numeric } from './Fields';
import { Diagram } from './Diagram';
export function Table({ columns, rows }: { columns: string[]; rows: Cell[][] }) {
  return (
    <div className="of-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((line, i) => (
            <tr key={i}>
              {line.map((x, j) => (
                <td key={j}>{typeof x === 'number' ? fmt(x) : (x ?? '—')}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Reference({ v }: { v: View }) {
  const ok = !v.benchmark.some((x) => x.difference);
  return (
    <div className="of-pad of-stack">
      <h2>DGX B300 DC Busbar · 4 SU</h2>
      <p>Compute only · Spectrum-4 SN5600 · 256 nodes · twin-plane · rail-aligned · before spares</p>
      <strong className={ok ? 'of-good' : 'of-warn'}>
        {ok ? 'All 11 quantities match' : 'Current inputs differ from Table 7'}
      </strong>
      <Table
        columns={['Component', 'Official', 'Calculated', 'Δ']}
        rows={v.benchmark.map((x) => [x.item, x.official, x.calculated, x.difference])}
      />
      <p>
        <a href={references[0][1]}>{references[0][0]}</a> · Last tested{' '}
        {new Date().toLocaleDateString('en-CA')}
      </p>
      <p>Port maps are inferred. Quantity reproduction does not certify hardware interoperability.</p>
    </div>
  );
}
export function Issues({ v }: { v: View }) {
  return (
    <div className="of-pad of-stack">
      <h3>{draft}</h3>
      {v.issues.map((x, i) => (
        <p key={i} className={x.level === 'Critical' ? 'of-bad' : ''}>
          <b>
            {x.id} · {x.level}
          </b>{' '}
          — {x.message}
        </p>
      ))}
      <h3>Assumptions & exclusions</h3>
      {v.assumptions.map((x) => (
        <p key={x}>{x}</p>
      ))}
      <Table
        columns={['Segment', 'Cable', 'Loss margin (dB)']}
        rows={v.paths.map((x) => [x.id, x.sku, x.margin])}
      />
      <h3>Sources & versions</h3>
      {references.map(([label, url]) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          {label} ↗
        </a>
      ))}
      <small>
        {Object.entries(v.version)
          .map((x) => x.join(' '))
          .join(' · ')}
      </small>
    </div>
  );
}
export function Totals({ v, tab }: { v: View; tab: (s: string) => void }) {
  const { stats, topology: t, config: c } = v;
  const chosen: Metric[] = ['modules', 'cables', 'spares', 'purchase'];
  return (
    <>
      <div className="of-grid">
        {chosen.map((k, i) => (
          <button key={k} onClick={() => tab('BOM')}>
            <span>{['Installed optics', 'Cable assemblies', 'Spare optics', 'Optics to buy'][i]}</span>
            <strong>{fmt(stats[k])}</strong>
          </button>
        ))}
      </div>
      <div className="of-line of-caption">
        <span>
          {fmt(stats.gpus)} GPUs · {fmt(stats.nodes)} nodes · {fmt(stats.racks)} racks
        </span>
        <button onClick={() => tab('Power & cost')}>
          {fmt(stats.typical)} kW est. ·{' '}
          {stats.capex === null ? 'Price required' : c.currency + ' ' + fmt(stats.capex)}{' '}
          <ArrowUpRight size={13} />
        </button>
      </div>
      {t.size.unused > 0 && (
        <p className="of-notice">
          {fmt(t.size.requested)} requested · {fmt(stats.gpus)} installed · {fmt(t.size.unused)} unused ·
          last rack {fmt(t.size.utilization)}% full
        </p>
      )}
    </>
  );
}
export function Details({ v }: { v: View }) {
  const { topology: t, config: c } = v;
  return (
    <div className="of-pad of-stack">
      <h3>Capacity & provisioning</h3>
      <p>
        {v.label} · {scope(c)}
      </p>
      <Table
        columns={['Parameter', 'Value']}
        rows={[
          ['Leaf down / up', t.leaf.down + ' / ' + t.leaf.up],
          ['Target / configured', c.ratio + ':1 / ' + fmt(t.configured) + ':1'],
          ['Active / worst', fmt(t.active) + ':1 / ' + fmt(t.worst) + ':1'],
          ['Endpoints', t.endpoints],
          ['Single-rail two-tier limit (k = 1)', t.limit],
          ['NICs / cages per node', c.nics + ' / ' + c.cages],
          ['Last rack utilization', fmt(t.size.utilization) + '%'],
          [
            'Expansion · separate from purchase',
            v.expansion
              ? fmt(v.expansion.nodes) + ' nodes / ' + fmt(v.expansion.installed) + ' GPUs'
              : 'Off',
          ],
        ]}
      />
      <Table
        columns={['Plane', 'Pod', 'Children', 'Min. switches', 'Allocated', 'Links / pair']}
        rows={t.allocations.map((a) => [
          a.plane,
          a.pod || 'Core',
          a.leaves,
          a.lower,
          a.count,
          a.k || 'Balanced',
        ])}
      />
      <Table
        columns={['Metric', 'Result']}
        rows={(Object.keys(metrics) as Metric[]).map((k) => [metrics[k], v.stats[k]])}
      />
    </div>
  );
}
export function Bom({
  v,
  p,
  set,
  locked,
}: {
  v: View;
  p: Project;
  set: (p: Project) => void;
  locked: boolean;
}) {
  return (
    <div className="of-pad of-stack">
      <p>{draft} · Spares round up per SKU. Expand a part to edit prices and spare quantities.</p>
      <div className="of-scroll">
        <table>
          <thead>
            <tr>
              {['Part number', 'Installed', 'Spares', 'Purchase', 'Unit ' + p.config.currency].map(
                (x) => (
                  <th key={x}>{x}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {v.bom.map((b) => {
              const edit = (k: keyof Overrides[string], label: string, placeholder?: number) => (
                <Numeric
                  value={p.overrides[b.sku]?.[k]}
                  label={b.sku + ' ' + label}
                  disabled={locked}
                  placeholder={placeholder == null ? 'Required' : String(placeholder)}
                  step={k === 'min' || k === 'count' ? 1 : 0.01}
                  onChange={(n) =>
                    set({
                      ...p,
                      overrides: { ...p.overrides, [b.sku]: { ...p.overrides[b.sku], [k]: n } },
                    })
                  }
                />
              );
              return (
                <tr key={b.sku}>
                  <td>
                    <details>
                      <summary>{b.sku}</summary>
                      <div className="of-stack of-item">
                        <p>
                          {b.vendor} · {b.spec}
                        </p>
                        {Object.entries(b.uses).map(([k, n]) => (
                          <small key={k}>
                            {k} × {n}
                          </small>
                        ))}
                        {b.pmd && (
                          <p>
                            {b.connector} · {b.fiber} · {b.lane}G/lane · {b.reach} m
                          </p>
                        )}
                        <label>Spare % {edit('rate', 'rate', p.config.spare)}</label>
                        <label>Minimum {edit('min', 'minimum', p.config.minimum)}</label>
                        <label>Exact spares {edit('count', 'manual spare', b.spares)}</label>
                        {b.kind !== 'Switch' && (
                          <>
                            <label>Typical W {edit('watts', 'watts', b.typical)}</label>
                            <label>Peak W {edit('peak', 'peak', b.maximum)}</label>
                          </>
                        )}
                      </div>
                    </details>
                    <small>{b.spec}</small>
                  </td>
                  <td>{fmt(b.installed)}</td>
                  <td>{fmt(b.spares)}</td>
                  <td>
                    <b>{fmt(b.purchase)}</b>
                  </td>
                  <td>{edit('price', 'price')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Purchase includes {fmt(v.stats.purchase)} optics and {fmt(v.stats.cablePurchase)} cables. Server
        hardware is excluded.
      </p>
    </div>
  );
}
export function Costs({ v }: { v: View }) {
  const { power: w, cost: b } = v;
  return (
    <div className="of-pad of-stack">
      <h3>Power & energy</h3>
      <p>
        {v.assumptions[2]} {w.cpo && 'Integrated optics power is missing.'}
      </p>
      <Table
        columns={['Metric', 'Estimate']}
        rows={[
          ['Typical / peak kW', fmt(w.typical) + ' / ' + fmt(w.maximum)],
          ['Module kW', w.modules],
          ['Active cable kW', w.activeCables],
          ['Annual kWh', w.annual],
          ['Annual electricity · ' + b.currency, w.energy ?? (w.cpo ? 'Unknown' : 'Price Required')],
        ]}
      />
      <h3>Budget · {b.currency}</h3>
      <p>
        Set unit prices in BOM and electricity in Engineering. Maintenance is annual. Replacements are a
        single project allowance.
      </p>
      <Table
        columns={['Metric', b.currency]}
        rows={Object.entries(b)
          .slice(1)
          .map(([k, n], i) => [
            [
              'CAPEX',
              'Modules',
              'Cables',
              'Spare parts',
              'Optics + cable / GPU',
              'Optics + cable / node',
              'Optics + cable / rack',
              '3-year TCO',
              '5-year TCO',
              v.config.years + '-year TCO',
            ][i],
            n ?? 'Price Required',
          ])}
      />
    </div>
  );
}
export function Comparison({ v, a }: { v: View; a: Snapshot }) {
  return (
    <div className="of-pad of-stack">
      <h3>Design A · locked</h3>
      <p>
        {scope(a.config)} · {a.status}
      </p>
      <h3>Design B · current</h3>
      <p>
        {scope(v.config)} · {v.status}
      </p>
      <p>
        Check scope, bandwidth and redundancy before comparing costs. Missing prices or different
        currencies suppress money deltas.
      </p>
      <Table columns={['Metric', 'A', 'B', 'Δ B − A']} rows={compare(a, v)} />
      <details>
        <summary>Assumptions by design</summary>
        {[a, v].map((x, i) => (
          <p key={i}>
            {i ? 'B' : 'A'} · {x.assumptions.join(' ')}
          </p>
        ))}
      </details>
    </div>
  );
}
export type PortPage = { rows: Cell[][]; start: number; count: number; request: number };
function PortEditor({
  p,
  set,
  locked,
  link,
}: {
  p: Project;
  set: (p: Project) => void;
  locked: boolean;
  link: Cell[] | null;
}) {
  const [side, choose] = useState<'a' | 'b'>('b');
  const [swap, other] = useState<number>(),
    [meters, length] = useState<number>(),
    [all, group] = useState(false);
  const device = String(link?.[side === 'a' ? 6 : 9] ?? ''),
    edits = p.patches ?? [];
  return (
    <div className="of-stack">
      {link && (
        <>
          <h3>
            Edit {link[0]} · {link[5]}
          </h3>
          <div className="of-fields">
            <label>
              Endpoint
              <select value={side} onChange={(e) => choose(e.target.value as 'a' | 'b')}>
                <option value="a">{link[6]}</option>
                <option value="b">{link[9]}</option>
              </select>
            </label>
            <label>
              Swap with link number
              <Numeric label="Swap with link number" min={1} step={1} value={swap} onChange={other} />
            </label>
            <label>
              Route before slack (m)
              <Numeric
                label="Route before slack"
                min={0.1}
                max={10000}
                value={meters}
                onChange={length}
              />
            </label>
            <label>
              Route scope
              <select value={Number(all)} onChange={(e) => group(!!Number(e.target.value))}>
                <option value={0}>This link</option>
                <option value={1}>Device in this segment</option>
              </select>
            </label>
          </div>
          <p>
            Swap ports within the selected device and plane. Enter the number after LNK-. Leave either
            change blank to keep its current setting.
          </p>
          <button
            className="of-button"
            disabled={locked || (!swap && !meters) || edits.length >= 500}
            onClick={() => {
              set({
                ...p,
                patches: [
                  ...edits,
                  { link: Number(String(link[0]).slice(4)), device, side, swap, meters, all },
                ],
              });
              other(undefined);
              length(undefined);
            }}
          >
            Apply port edit
          </button>
        </>
      )}
      {edits.map((x, i) => (
        <div className="of-line" key={i}>
          <small>
            LNK-{x.link} · {x.device} {x.swap ? '↔ LNK-' + x.swap : ''}{' '}
            {x.meters ? x.meters + ' m' + (x.all ? ' device' : '') : ''}
          </small>
          <button
            className="of-link"
            disabled={locked}
            onClick={() => set({ ...p, patches: edits.filter((_, j) => j !== i) })}
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  );
}
export function Ports({
  p,
  set,
  locked,
  page,
  query,
  search,
  send,
}: {
  p: Project;
  set: (p: Project) => void;
  locked: boolean;
  page?: PortPage;
  query: string;
  search: (s: string) => void;
  send: (x: object) => void;
}) {
  const [link, select] = useState<Cell[] | null>(null);
  const [start, position] = useState(0),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => send({ op: 'ports', start, query, request: Date.now() }), 60);
    return () => clearTimeout(timer);
  }, [start, query, send]);
  return (
    <div className="of-pad of-stack">
      <div className="of-inline">
        <Search size={17} />
        <input
          aria-label="Search ports"
          placeholder="Find device, TRX, cable or link ID"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            position(0);
            box.current!.scrollTop = 0;
          }}
        />
        <button className="of-button" onClick={() => send({ op: 'mapping' })}>
          CSV
        </button>
      </div>
      <small>{fmt(page?.count)} links · port = cage / logical side · select a link ID to edit</small>
      <PortEditor
        p={p}
        locked={locked}
        set={(next) => {
          select(null);
          set(next);
        }}
        link={link}
      />
      <div
        ref={box}
        className="of-scroll of-ports"
        onScroll={(e) => position(Math.max(0, Math.floor(e.currentTarget.scrollTop / 36) - 6))}
      >
        <table>
          <thead>
            <tr>
              {headings.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {page && (
              <>
                <tr style={{ height: page.start * 36 }} />
                {page.rows.map((r) => (
                  <tr key={r[0]}>
                    {r.map((x, i) => (
                      <td key={i}>
                        {i === 0 ? (
                          <button className="of-link" onClick={() => select(r)}>
                            {x}
                          </button>
                        ) : (
                          x
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr style={{ height: Math.max(0, page.count - page.start - page.rows.length) * 36 }} />
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
export function Auditor({
  audit,
  read,
  load,
  disabled,
}: {
  audit?: Audit;
  read: (file: File) => void;
  load: (p: Project) => void;
  disabled: boolean;
}) {
  return (
    <div className="of-pad of-stack">
      <h2>
        <Upload size={17} />
        Audit an existing BOM
      </h2>
      <p>
        Compare purchase quantities with this configuration. Files stay in this browser. Use Part Number
        and Purchase Qty columns, the exported port map or a project file.
      </p>
      <input
        type="file"
        aria-label="Audit file"
        accept=".csv,.xlsx,.json"
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) read(f);
          e.target.value = '';
        }}
      />
      {audit && (
        <>
          <strong>
            {fmt(audit.rows)} rows · {fmt(audit.count)} findings{' '}
            {audit.count > 500 && '· first 500 shown'}
          </strong>
          {audit.project && (
            <button className="of-button" onClick={() => load(audit.project!)}>
              Load & recalculate project
            </button>
          )}
          <Table
            columns={['Result', 'Item', 'Detail']}
            rows={audit.findings.map((f) => [f.level, f.item, f.detail])}
          />
        </>
      )}
    </div>
  );
}
export function PrintReport({ v, a, audit }: { v: View; a?: Snapshot; audit?: Audit }) {
  return (
    <div className="of-report">
      <h1>GPU Fabric Planner · {draft}</h1>
      <p>
        {v.status} · {scope(v.config)}
      </p>
      <Diagram v={v} inspect={() => {}} />
      <Details v={v} />
      <Table
        columns={['Part', 'Installed', 'Spare', 'Buy', 'Unit price']}
        rows={v.bom.map((b) => [b.sku, b.installed, b.spares, b.purchase, b.price])}
      />
      <Costs v={v} />
      <Issues v={v} />
      {a && <Comparison v={v} a={a} />}
      {audit && (
        <Table
          columns={['Result', 'Item', 'Detail']}
          rows={audit.findings.map((f) => [f.level, f.item, f.detail])}
        />
      )}
    </div>
  );
}
