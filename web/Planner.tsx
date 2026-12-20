import { flushSync } from 'react-dom';
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Download,
  Network,
  ScanLine,
  LockKeyhole,
  LockKeyholeOpen,
  SlidersHorizontal,
  Zap,
  FlaskConical,
  ShieldCheck,
  ArrowRight,
  GitCompare,
  ChevronDown,
  FolderOpen,
  Share2,
  TriangleAlert,
  Info,
} from 'lucide-react';
import { parseProject, Project, serialize, change as revise } from '../core/config';
import { initial, pages, root } from '../core/pages';
import { Snapshot } from '../core/engine';
import { View } from '../core/view';
import type { Audit } from '../core/audit';
import { Fields } from './Fields';
import { Diagram } from './Diagram';
import { download, storeDraft } from './local';
import { calculatorUrl, quoteUrl } from './quote';
import {
  Auditor,
  Bom,
  Comparison,
  Costs,
  Details,
  Issues,
  PortPage,
  Ports,
  PrintReport,
  Reference,
  Totals,
} from './Results';
import { Lab, Share } from './Extras';
import './style.css';
const modes = ['Quick Estimate', 'Engineering Mode', 'BOM Audit', 'Future Lab'];
const icons = [Zap, SlidersHorizontal, ScanLine, FlaskConical];
export default function Planner({
  slug,
  embed,
  offline,
  createWorker,
  start,
}: {
  slug: string;
  embed: string;
  offline: boolean;
  createWorker: () => Worker;
  start?: Project;
}) {
  const page = pages[slug];
  const [mode, setMode] = useState(page.mode ?? modes[0]),
    [tab, show] = useState('Overview');
  const [p, set] = useState(() => start ?? initial(slug));
  const [past, history] = useState<Project[]>([]),
    [future, redo] = useState<Project[]>([]);
  const [v, view] = useState<View>(),
    [a, save] = useState<Snapshot>(),
    [locked, lock] = useState(false);
  const [busy, work] = useState(''),
    [error, fail] = useState(''),
    [note, tell] = useState(''),
    [retry, run] = useState(0);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true)),
      after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  const [ports, rows] = useState<PortPage>(),
    [query, search] = useState(''),
    [audit, findings] = useState<Audit>();
  const worker = useRef<Worker | null>(null),
    input = useRef<HTMLInputElement>(null);
  const lab = mode === modes[3],
    auditing = mode === modes[2],
    ref = mode === 'Reference',
    quick = mode === modes[0];
  const revision = useRef(0),
    request = useRef(0),
    running = useRef(false),
    previous = useRef<Project | null>(null);
  const stop = useCallback(() => {
    revision.current++;
    worker.current?.terminate();
    worker.current = null;
    previous.current = null;
    running.current = false;
  }, []);
  const send = useCallback(
    (data: { op?: string; a?: Snapshot; file?: File }) => {
      if (!worker.current || !previous.current || (running.current && data.op !== 'ports')) return;
      if (data.op !== 'ports') {
        running.current = true;
        work('Processing ' + data.op + '…');
        fail('');
        tell('');
      }
      worker.current.postMessage({
        ...data,
        revision: revision.current,
        request: data.op === 'ports' ? ++request.current : undefined,
      });
    },
    [v],
  );
  function change(next: Project) {
    if (locked) return;
    history((h) => [...h.slice(-49), p]);
    redo([]);
    set(next);
  }
  function go(t: string) {
    show(t);
    if (ref || auditing) setMode(modes[0]);
  }
  function load(next: Project) {
    if (locked) {
      fail('Unlock the configuration before loading a project.');
      return;
    }
    change(next);
    go('Overview');
    tell('Project loaded');
  }
  useEffect(() => stop, [lab, retry, createWorker, stop]);
  useEffect(() => {
    if (lab) {
      work('');
      return;
    }
    const prev = previous.current;
    if (
      !running.current &&
      prev &&
      prev.config === p.config &&
      prev.overrides === p.overrides &&
      prev.patches === p.patches &&
      prev.custom === p.custom &&
      prev.imported === p.imported
    ) {
      previous.current = p;
      worker.current?.postMessage({ op: 'metadata', project: p });
      return;
    }
    if (running.current) stop();
    const epoch = ++revision.current;
    previous.current = null;
    work('Calculating…');
    fail('');
    findings(undefined);
    rows(undefined);
    const timer = setTimeout(() => {
      if (epoch !== revision.current) return;
      const unavailable = () => {
        if (epoch !== revision.current) return;
        stop();
        fail('Worker unavailable. Retry or reload the page.');
        work('');
        view(undefined);
      };
      try {
        const w = worker.current ?? createWorker();
        worker.current = w;
        running.current = true;
        w.onerror = unavailable;
        w.onmessage = ({ data }) => {
          if (w !== worker.current || data.revision !== revision.current) return;
          if (data.progress !== undefined) {
            work('Calculating · ' + data.progress + '%');
            return;
          }
          if (data.ports) {
            if (data.ports.request === request.current) rows(data.ports);
            return;
          }
          if (data.op !== 'ports') {
            running.current = false;
            work('');
          }
          if (data.view) {
            previous.current = p;
            view(data.view);
          }
          if (data.error) {
            fail(data.error);
            if (data.op === 'calculate') view(undefined);
          }
          if (data.download) download(data.download, data.ext);
          if (data.audit) findings(data.audit);
        };
        w.postMessage({ op: 'calculate', project: p, revision: epoch });
      } catch {
        unavailable();
      }
    }, 40);
    return () => clearTimeout(timer);
  }, [p, lab, retry, createWorker, stop]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => tell(''), 4500);
    return () => clearTimeout(t);
  }, [note]);
  async function local(op: 'save' | 'restore' | 'delete') {
    try {
      const raw = await storeDraft(op, serialize(p));
      if (op === 'restore') {
        if (!raw) throw Error('No local draft found.');
        load(parseProject(raw));
      } else tell(op === 'save' ? 'Draft saved on this device.' : 'Local draft deleted.');
    } catch (e) {
      fail(String(e));
    }
  }
  function compareNow() {
    if (!v) return;
    if (!a) save({ config: v.config, stats: v.stats, assumptions: v.assumptions, status: v.status });
    go('Compare');
  }
  function expand() {
    if (!v || !v.expansion || locked) return;
    save({ config: v.config, stats: v.stats, assumptions: v.assumptions, status: v.status });
    const qty = Math.ceil(p.config.quantity * (1 + p.config.expansion / 100));
    change(revise(revise(p, 'quantity', qty), 'expansion', 0));
    go('Compare');
  }
  function menuClose() {
    document.querySelectorAll<HTMLDetailsElement>('.of-menu[open]').forEach((x) => (x.open = false));
  }
  useEffect(() => {
    function dismiss(e: Event) {
      if (!(e.target as HTMLElement).closest('.of-menu')) menuClose();
    }
    document.addEventListener('click', dismiss);
    return () => document.removeEventListener('click', dismiss);
  }, []);
  const invalid = v?.status === 'INVALID';
  const actions = (
    <>
      <button
        className="of-button"
        disabled={!v || !!busy}
        title="Save current design as A and edit B"
        onClick={compareNow}
      >
        <GitCompare size={16} />
        {a ? 'Compare A/B' : 'Compare Designs'}
      </button>
      <details className="of-menu">
        <summary className="of-button of-primary">
          <Download size={16} />
          Export BOM
          <ChevronDown size={14} />
        </summary>
        <div onClick={menuClose}>
          <button disabled={!v || !!busy} onClick={() => send({ op: 'xlsx', a })}>
            Excel · 14 sheets
          </button>
          <button disabled={!v || !!busy} onClick={() => send({ op: 'csv' })}>
            CSV · purchase BOM
          </button>
          <button disabled={!v || !!busy} onClick={() => send({ op: 'mapping' })}>
            CSV · port mapping
          </button>
          <button disabled={!v || !!busy} onClick={() => window.print()}>
            PDF · print report
          </button>
          <button disabled={!v || !!busy} onClick={() => download(serialize(p), 'json')}>
            JSON · project
          </button>
          {!offline && !embed && !invalid && !busy && v && (
            <div className="gfp-quote">
              Need MPO trunks or OS2 cables?
              <a target="_blank" rel="noreferrer" href={quoteUrl(p)}>
                Request a quote from IDCmesh ↗
              </a>
              <small>Review sizing before sending. Prices and files stay local.</small>
            </div>
          )}
        </div>
      </details>
    </>
  );
  return (
    <div className={'of ' + (embed === 'dark' ? 'of-dark' : '')} id="top">
      {!embed && (
        <header className="gfp-header">
          <div className="of-wrap gfp-top">
            <div className="gfp-identity">
              <Network aria-hidden="true" size={28} />
              <div>
                <h1>GPU Fabric Planner</h1>
                <p>OpenFabric · v2.0</p>
              </div>
            </div>
            <div className="gfp-jump">
              <span className="of-private">
                <ShieldCheck size={16} /> Runs locally
              </span>
              <a href={SOURCE_URL + '/blob/main/docs/methodology.md'} target="_blank" rel="noreferrer">
                Methodology ↗
              </a>
              <a href={SOURCE_URL} target="_blank" rel="noreferrer">
                GitHub ↗
              </a>
            </div>
          </div>
        </header>
      )}
      <div className="of-wrap of-main">
        {!embed && (
          <div className="gfp-start">
            <div>
              <h2>Network design</h2>
              <p>Size the fabric, inspect port assignments and export a bill of materials.</p>
            </div>
            <label>
              Load an example
              <select
                value=""
                onChange={(e) => {
                  const key = e.target.value;
                  if (!key || locked) return;
                  change(initial(key));
                  setMode(pages[key].mode);
                  show('Overview');
                  save(undefined);
                }}
                disabled={locked}
              >
                <option value="" disabled>
                  Choose scenario…
                </option>
                {Object.entries(pages).map(([id, m]) => (
                  <option value={id} key={id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="of-line of-toolbar">
          <div className="of-modes">
            {modes.map((name, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={name}
                  aria-pressed={mode === name}
                  onClick={() => {
                    setMode(name);
                    if (auditing || ref || lab) show('Overview');
                  }}
                >
                  <Icon size={16} />
                  {name}
                </button>
              );
            })}
          </div>
          {!lab && (
            <div className="of-inline of-tools">
              <button
                title={locked ? 'Unlock configuration' : 'Lock configuration'}
                aria-label={locked ? 'Unlock configuration' : 'Lock configuration'}
                onClick={() => lock(!locked)}
              >
                {locked ? <LockKeyhole size={17} /> : <LockKeyholeOpen size={17} />}
              </button>
              {!offline && (
                <button aria-label="Share design" title="Share design" onClick={() => go('Share')}>
                  <Share2 size={17} />
                </button>
              )}
              <details className="of-menu">
                <summary>
                  <FolderOpen size={17} />
                  Project
                  <ChevronDown size={14} />
                </summary>
                <div onClick={menuClose}>
                  <button disabled={locked} onClick={() => input.current?.click()}>
                    Open JSON
                  </button>
                  <button disabled={!v || !!busy} onClick={() => download(serialize(p), 'json')}>
                    Save JSON
                  </button>
                  <button disabled={!v || !!busy} onClick={() => local('save')}>
                    Save local draft
                  </button>
                  <button disabled={locked} onClick={() => local('restore')}>
                    Restore draft
                  </button>
                  <button onClick={() => local('delete')}>Delete local draft</button>
                </div>
              </details>
              <input
                hidden
                ref={input}
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f)
                    try {
                      if (f.size > 2000000) throw Error('Project exceeds 2 MB');
                      load(parseProject(await f.text()));
                    } catch (e) {
                      fail(String(e));
                    }
                }}
              />
            </div>
          )}
        </div>
        {note && (
          <div role="status" className="of-notice">
            {note}
          </div>
        )}
        {error && (
          <div role="alert" className="of-notice of-bad">
            {error}{' '}
            <button className="of-link" onClick={() => run(retry + 1)}>
              Retry
            </button>
          </div>
        )}
        {lab ? (
          <Lab />
        ) : (
          <div className="of-workspace">
            {!ref && (
              <Fields
                p={p}
                view={v}
                quick={quick || auditing}
                set={change}
                engineer={() => setMode(modes[1])}
                locked={locked}
                undo={
                  !past.length
                    ? undefined
                    : () => {
                        redo([p, ...future]);
                        set(past.at(-1)!);
                        history(past.slice(0, -1));
                      }
                }
                redo={
                  !future.length
                    ? undefined
                    : () => {
                        history([...past, p]);
                        set(future[0]);
                        redo(future.slice(1));
                      }
                }
              />
            )}
            <div className={'of-output ' + (ref ? 'of-span' : '')}>
              {busy && (
                <div role="status" className="of-loading">
                  {busy}
                  <button
                    onClick={() => {
                      stop();
                      view(undefined);
                      work('');
                      fail('Processing canceled.');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}
              {v && (
                <>
                  <section className="of-card" aria-busy={!!busy}>
                    {ref ? (
                      <Reference v={v} />
                    ) : auditing ? (
                      <Auditor
                        audit={audit}
                        disabled={!!busy}
                        read={(file) => send({ op: 'audit', file })}
                        load={load}
                      />
                    ) : (
                      <>
                        <div className="of-line of-heading of-results">
                          <div>
                            <h2>Fabric estimate</h2>
                            <small>{v.label}</small>
                          </div>
                          <div className="of-inline">{actions}</div>
                        </div>
                        {!locked &&
                          !busy &&
                          p.config.topology === '2-Tier' &&
                          v.issues.some((x) => x.id === 'VAL-16') && (
                            <button
                              className="of-button"
                              onClick={() => change(revise(p, 'topology', '3-Tier'))}
                            >
                              Try a three-tier Clos
                            </button>
                          )}
                        <Totals v={v} tab={go} />
                        <nav className="of-tabs">
                          {[
                            'Overview',
                            'BOM',
                            'Ports',
                            'Power & cost',
                            'Checks',
                            ...(a ? ['Compare'] : []),
                            ...(tab === 'Share' ? ['Share'] : []),
                          ].map((t) => (
                            <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
                              {t}
                              {t === 'Checks' ? ' (' + v.issues.length + ')' : ''}
                            </button>
                          ))}
                        </nav>
                        {invalid && (
                          <button className="of-alert" onClick={() => go('Checks')}>
                            <TriangleAlert size={16} />
                            Invalid draft · {v.issues.find((x) => x.level === 'Critical')?.message}
                          </button>
                        )}
                        {p.patches?.length && tab !== 'Ports' ? (
                          <button className="of-pending" onClick={() => go('Ports')}>
                            {p.patches.length} manual port edits · Review
                          </button>
                        ) : null}
                        {tab === 'Overview' && (
                          <>
                            {v.expansion && (
                              <div className="of-notice">
                                Future · {v.expansion.installed} GPUs · {v.expansion.nodes} nodes
                                <button
                                  className="of-link"
                                  disabled={
                                    locked ||
                                    !!busy ||
                                    p.locks.includes('quantity') ||
                                    p.locks.includes('expansion')
                                  }
                                  onClick={expand}
                                >
                                  Save current as A & size expansion as B
                                </button>
                              </div>
                            )}
                            <Diagram
                              key={[v.config.preset, v.config.planes, v.topology.podCount].join()}
                              v={v}
                              inspect={(s) => {
                                search(s);
                                go('Ports');
                              }}
                            />
                            <details>
                              <summary>Capacity, bandwidth & fiber totals</summary>
                              <Details v={v} />
                            </details>
                          </>
                        )}
                        {tab === 'BOM' && <Bom v={v} p={p} locked={locked} set={change} />}
                        {tab === 'Ports' && (
                          <Ports
                            p={p}
                            set={change}
                            locked={locked}
                            query={query}
                            search={search}
                            send={send}
                            page={ports}
                          />
                        )}
                        {tab === 'Power & cost' && <Costs v={v} />}
                        {tab === 'Compare' && a && (
                          <>
                            <Comparison a={a} v={v} />
                            <button
                              className="of-button of-pad"
                              onClick={() => {
                                save(undefined);
                                go('Overview');
                              }}
                            >
                              Clear Design A
                            </button>
                          </>
                        )}
                        {tab === 'Checks' && <Issues v={v} />}
                        {tab === 'Share' && <Share p={p} />}
                        {!invalid && tab !== 'Checks' && (
                          <button className="of-pending" onClick={() => go('Checks')}>
                            <Info size={15} />
                            Pending verification · Review assumptions and exclusions{' '}
                            <ArrowRight size={14} />
                          </button>
                        )}
                      </>
                    )}
                  </section>
                </>
              )}
            </div>
          </div>
        )}
        {!embed && (
          <footer className="gfp-footer">
            <span>
              OpenFabric · GPU Fabric Planner ·{' '}
              <a href={SOURCE_URL + '/blob/main/CONTRIBUTING.md'} target="_blank" rel="noreferrer">
                Contribute ↗
              </a>
            </span>
            <span>
              Maintained by IDCmesh ·{' '}
              <a href={calculatorUrl} target="_blank" rel="noreferrer">
                Open the IDCmesh calculator ↗
              </a>
            </span>
          </footer>
        )}
      </div>
      {v && !lab && printing && <PrintReport v={v} a={a} audit={audit} />}
    </div>
  );
}
