# Architecture and extension points

The project has three independent entry points. No application server, database, external script or account is required.

| Layer | Responsibility |
|---|---|
| data/ | GPU layouts, switch modes, optical profiles, project defaults, templates and scenario shortcuts |
| core/config.ts | Resolve base + GPU profile + preset overrides. Validate data and import versioned projects |
| core/topology.ts | Size nodes and racks, partition by plane, rail and pod, allocate Clos links, replay endpoint edits |
| core/physical.ts | Track device-local cages, group lanes and modules, check media and optical loss |
| core/engine.ts | Reconcile inventory, add spares and prices, compute energy, cost and warnings |
| core/report.ts, core/workbook.ts | Sanitize text, generate CSV and stream worksheets into a ZIP archive |
| core/view.ts, core/svg.ts | Compact summaries and deterministic diagrams for automation |
| web/ | React application and a dedicated browser worker. The worker also runs the audit parser |
| cli/ | Node CLI. It imports the same public API as a downstream application |

The browser keeps the current physical graph inside its worker. Price and spare edits recompute summaries. Structural edits invalidate the graph. Search returns up to 42 rows at a time. Node callers can use createCalculationSession() for interactive changes and must treat returned graph objects as read-only. The full object exposes topology.devices, edges, modules, cables, bom, power, stats and issues.

## API

~~~ts
import { project, calculateFabric, library, topologySvg, workbook } from 'gpu-fabric-planner';

const p = project('DGX B300 Spectrum-X');
p.config.quantity = 1024;
const hardware = structuredClone(library);
const first = calculateFabric(p, hardware);
const part = first.bom.find(item => item.kind === 'Module');
if (part) p.overrides[part.sku] = { rate: 3, price: 100 };
const r = calculateFabric(p, hardware);
const diagram = topologySvg(r);
const excel = await workbook(r, p);
~~~

Modify existing switch records at runtime by passing a library copy. For new selectable model names, edit data/switches.json and rebuild. The hardware dictionary is part of the build. The published ESM entry does not import React. The CLI and ESM bundles have no runtime package dependencies. The CLI outputs a compact report with derived quantities. Call calculateFabric for individual physical links or use the XLSX export.

## Example selection and sharing

The browser uses relative single-page URLs. Append **?example=reference-designs** to inspect the 11-row B300 comparison. **?embed=compact**, **?embed=full** and **?embed=dark** work under a subpath. The design fragment takes precedence over examples. Updating the fragment loads a new project and resets undo history. Check the rules version and hardware catalog revision before exchanging links. A full project JSON includes per-SKU data and may contain confidential prices.

## Limits

The solver models homogeneous nodes, up to 110,000 host endpoints, 350,000 links and 500 edits. The audit file limit is 32 MiB and 110,000 recognized data rows. At most 500 findings are displayed. The XLSX reader screens XML for embedded content and formulas before parsing. Large workbooks can still exhaust browser memory. Model a representative pod if necessary. The standalone SKU catalog and source-linked defaults are planning aids, never certification evidence.
