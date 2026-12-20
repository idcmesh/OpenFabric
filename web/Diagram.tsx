import { useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Network, ChevronDown } from 'lucide-react';
import { View } from '../core/view';
import { download, fmt } from './local';
const times = (n: number) => Array.from({ length: n }, (_, i) => i);
export function Diagram({ v, inspect }: { v: View; inspect: (s: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [plane, setPlane] = useState(0),
    [pod, setPod] = useState(0),
    [zoom, scale] = useState(1),
    [pan, move] = useState([0, 0]);
  const drag = useRef<number[]>([]),
    canvas = useRef<SVGSVGElement>(null);
  const { config: c, stats, topology: t } = v;
  const planes = plane ? [plane] : times(Math.min(2, c.planes)).map((i) => i + 1);
  const three = c.topology === '3-Tier',
    height = three ? 401 : 310;
  const switches = t.devices.filter(
    (d) => d.plane && (!plane || plane === d.plane) && (!pod || pod === d.pod || !d.pod),
  );
  const nodes = pod
    ? Math.ceil((pod * stats.nodes) / t.podCount) - Math.ceil(((pod - 1) * stats.nodes) / t.podCount)
    : stats.nodes;
  const layers = [
    ...(three ? [['Core', 'Backbone', c.back, c.core]] : []),
    ['Spine', 'Trunk', c.up, c.spine],
    ['Leaf', 'Access', c.down, c.leaf],
    ['Nodes', '', 0, c.preset],
  ] as [string, string, number, string][];
  const size = (role: string) =>
    role === 'Nodes' ? nodes : switches.filter((d) => d.role === role).length;
  const sum = (seg: string, role = '') =>
    Object.entries(v.groups).reduce((n, [key, g]) => {
      const [pl, po, s, r] = key.split('/');
      return (!plane || plane === +pl) && (!pod || pod === +po) && seg === s && (!role || role === r)
        ? n + (role ? g.modules : g.links)
        : n;
    }, 0);
  function exportDiagram(png: boolean) {
    const copy = canvas.current!.cloneNode(true) as SVGSVGElement;
    copy.setAttribute('width', '760');
    copy.setAttribute('height', String(height));
    copy.querySelector('#drawing')?.removeAttribute('transform');
    const text = new XMLSerializer().serializeToString(copy);
    if (!png) {
      download(text, 'svg');
      return;
    }
    const image = new Image();
    image.onload = () => {
      const el = document.createElement('canvas');
      el.width = 1520;
      el.height = height * 2;
      el.getContext('2d')!.drawImage(image, 0, 0, el.width, el.height);
      el.toBlob((blob) => {
        if (blob) download(blob, 'png');
      });
    };
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  }
  const center = (i: number) => (planes.length === 1 ? 367 : 250 + i * 230);
  const pos = (x: number, i: number, n: number) => x + (i - (n - 1) / 2) * (n === 2 ? 89 : 53);
  const count = (i: number) => (i === 0 ? 2 : 4);
  return (
    <section className="of-diagram">
      <div className="of-line of-chartbar">
        <h3>
          <Network size={17} />
          Compute fabric
        </h3>
        <div className="of-inline">
          <select aria-label="Plane" value={plane} onChange={(e) => setPlane(+e.target.value)}>
            <option value={0}>All planes</option>
            {times(c.planes).map((i) => (
              <option value={i + 1} key={i}>
                Plane {i + 1}
              </option>
            ))}
          </select>
          {t.podCount > 1 && (
            <select aria-label="Pod" value={pod} onChange={(e) => setPod(+e.target.value)}>
              <option value={0}>All pods</option>
              {times(t.podCount).map((i) => (
                <option value={i + 1} key={i}>
                  Pod {i + 1}
                </option>
              ))}
            </select>
          )}
          <button aria-label="Zoom in" onClick={() => scale(Math.min(4, zoom + 0.25))}>
            <ZoomIn size={16} />
          </button>
          <button aria-label="Zoom out" onClick={() => scale(Math.max(1, zoom - 0.25))}>
            <ZoomOut size={16} />
          </button>
          <button
            aria-label="Fit diagram"
            onClick={() => {
              scale(1);
              move([0, 0]);
            }}
          >
            <Maximize2 size={15} />
          </button>
        </div>
      </div>
      <div className="of-svg">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          ref={canvas}
          viewBox={'0 0 760 ' + height}
          role="img"
          aria-label="Aggregated compute network"
          onPointerDown={(e) => {
            drag.current = [e.clientX, e.clientY, ...pan];
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerUp={() => (drag.current = [])}
          onPointerCancel={() => (drag.current = [])}
          onPointerMove={(e) => {
            const [x, y, a, b] = drag.current;
            if (x != null) {
              const f = 760 / e.currentTarget.clientWidth;
              move([a + (e.clientX - x) * f, b + (e.clientY - y) * f]);
            }
          }}
          style={{ touchAction: zoom > 1 ? 'none' : 'pan-y' }}
        >
          <defs>
            <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r=".85" fill="#344861" />
            </pattern>
            <linearGradient id="metal" x2="0" y2="1">
              <stop stopColor="#314862" />
              <stop offset="1" stopColor="#152337" />
            </linearGradient>
          </defs>
          <rect width="760" height={height} fill="#0b1425" />
          <rect width="760" height={height} fill="url(#dots)" opacity=".58" />
          <g
            id="drawing"
            transform={
              'translate(' +
              (pan[0] + 380 * (1 - zoom)) +
              ' ' +
              (pan[1] + (height / 2) * (1 - zoom)) +
              ') scale(' +
              zoom +
              ')'
            }
            fontFamily="Arial,sans-serif"
            fontSize="13"
            fill="#a7bdd6"
          >
            {planes.map((p, i) => {
              const x = center(i),
                color = p % 2 ? '#52c8ff' : '#43ddc7';
              return (
                <g key={p} stroke={color}>
                  <text
                    x={x}
                    y="24"
                    fontSize="11"
                    textAnchor="middle"
                    letterSpacing="1.6"
                    fontWeight="bold"
                    fill={color}
                    stroke="none"
                  >
                    {!plane && c.planes > 2
                      ? 'PLANE GROUP ' + (i + 1)
                      : 'PLANE ' + String(p).padStart(2, '0')}
                  </text>
                  {layers.map(([role, seg], j) => {
                    const y = 53 + j * 91,
                      n = count(j),
                      host = role === 'Nodes';
                    if (!size(role)) return null;
                    return (
                      <g key={role}>
                        {seg &&
                          sum(seg) > 0 &&
                          times(n).map((a) =>
                            times(count(j + 1)).map((b) => {
                              if (seg === 'Access' && a !== b && a !== (b + 1) % 4) return null;
                              const from = pos(x, a, n),
                                to = pos(x, b, count(j + 1));
                              return (
                                <path
                                  key={a + '-' + b}
                                  d={
                                    'M' +
                                    from +
                                    ' ' +
                                    (y + 8) +
                                    ' C' +
                                    from +
                                    ' ' +
                                    (y + 42) +
                                    ', ' +
                                    to +
                                    ' ' +
                                    (y + 46) +
                                    ', ' +
                                    to +
                                    ' ' +
                                    (y + 80)
                                  }
                                  strokeOpacity={a === b ? 0.9 : 0.5}
                                  fill="none"
                                  strokeWidth="1.4"
                                />
                              );
                            }),
                          )}
                        {times(n).map((k) => {
                          const w = host ? 34 : n === 2 ? 74 : 44;
                          return (
                            <g
                              key={k}
                              transform={
                                'translate(' +
                                (pos(x, k, n) - w / 2) +
                                ' ' +
                                (y - (host ? 17 : 10)) +
                                ')'
                              }
                            >
                              <rect
                                width={w}
                                height={host ? 36 : 20}
                                rx="3"
                                fill="url(#metal)"
                                strokeWidth="1.2"
                              />
                              {times(host ? 4 : 1).map((u) => (
                                <g key={u} transform={'translate(0 ' + (host ? 3 + u * 8 : 5) + ')'}>
                                  <rect
                                    x="4"
                                    y="0"
                                    width={w - 8}
                                    height={host ? 6 : 10}
                                    rx="1"
                                    fill="#060f20"
                                    stroke="none"
                                  />
                                  {times(host ? 1 : Math.floor((w - 12) / 5)).map((o) => (
                                    <rect
                                      key={o}
                                      x={6 + o * 5}
                                      y="2"
                                      width={host ? 14 : 3}
                                      height={host ? 2 : 6}
                                      fill={host ? '#56708c' : o % 3 ? color : '#577495'}
                                      stroke="none"
                                    />
                                  ))}
                                  {host && (
                                    <circle cx={w - 8} cy="3" r="1.3" fill={color} stroke="none" />
                                  )}
                                </g>
                              ))}
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}
                </g>
              );
            })}
            {layers.map(([role, seg, speed, model], j) => {
              const y = 53 + j * 91;
              return (
                <g key={role}>
                  <text x="22" y={y} fill="white" fontWeight="bold" fontSize="16">
                    {fmt(size(role))} {role === 'Nodes' ? 'nodes' : role.toLowerCase()}
                  </text>
                  <text x="22" y={y + 18} fontSize="12">
                    {role === 'Nodes' ? fmt(nodes * c.gpus) + ' GPUs' : model}
                  </text>
                  {seg && (
                    <g>
                      <path d={'M588 ' + (y + 15) + 'h7v58h-7'} stroke="#526981" fill="none" />
                      <text x="607" y={y + 41} fill="#f3f8ff" fontWeight="bold">
                        {fmt(sum(seg))} × {speed}G
                      </text>
                      <text x="607" y={y + 58} fontSize="12">
                        {seg === 'Access' ? c.media : 'Optical'} links
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
            <text x="22" y={height - 14} fontSize="11">
              {c.protocol} · {c.planes} planes · {c.rails} rails · {t.podCount} pod
              {t.podCount === 1 ? '' : 's'} · {c.ratio}:1 target · {stats.racks} racks
            </text>
            <text x="739" y={height - 14} textAnchor="end" fontSize="10" fill="#839ab6">
              Generated with GPU Fabric Planner
            </text>
            {v.status === 'INVALID' && (
              <text x="738" y="22" fill="#ffb6aa" textAnchor="end">
                Invalid · draft
              </text>
            )}
          </g>
        </svg>
      </div>
      <div className="of-line of-caption">
        <span>
          Representative icons · {fmt(switches.reduce((n, d) => n + d.slots - d.used, 0))} free switch
          interfaces
        </span>
        <div className="of-inline">
          <button onClick={() => exportDiagram(false)}>SVG</button>
          <button onClick={() => exportDiagram(true)}>PNG</button>
          <button onClick={() => window.print()}>PDF</button>
        </div>
      </div>
      <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>Inspect layers & ports</summary>
        {expanded && (
          <div className="of-pad">
            {plane !== 0 && <p>Shared optics are attributed to their first connected plane.</p>}
            {layers
              .filter((x) => x[1])
              .map(([role, seg]) => (
                <p key={seg}>
                  {seg} · {fmt(sum(seg, role))} {role} modules +{' '}
                  {fmt(sum(seg, seg === 'Access' ? 'Node' : seg === 'Trunk' ? 'Leaf' : 'Spine'))} peer
                  modules
                </p>
              ))}
            <div className="of-scroll of-devices">
              {switches.map((d) => (
                <button key={d.id} onClick={() => inspect(d.id + ' ')}>
                  {d.id} · P{d.plane} · {d.down}↓ {d.up}↑ · {d.used}/{d.slots} interfaces
                </button>
              ))}
            </div>
          </div>
        )}
      </details>
    </section>
  );
}
