import Papa from 'papaparse';
import { strFromU8, unzipSync } from 'fflate';
import { Result, calculateFabric } from './engine.js';
import { parseProject, Project } from './config.js';
import { Cell, row } from './report.js';
type Finding = {
  level: 'Passed' | 'Critical' | 'Warning' | 'Optimization' | 'Insufficient Data';
  item: string;
  detail: string;
};
export type Audit = { findings: Finding[]; count: number; project?: Project; rows: number };
const norm = (v: Cell) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[\s_.-]/g, '');
function createAudit(r: Result) {
  const parts = new Map(r.bom.map((part) => [part.sku, part]));
  const findings: Finding[] = [],
    qty = new Map<string, number>(),
    seen = new Set<string>(),
    links = new Set<string>();
  let count = 0,
    rows = 0,
    hasInventory = false;
  function note(level: Finding['level'], item: string, detail: string) {
    count++;
    if (findings.length < 500) findings.push({ level, item, detail });
  }
  function table(header: Cell[]) {
    const h = header.map(norm);
    function col(...names: string[]) {
      return (
        names
          .map(norm)
          .map((name) => h.indexOf(name))
          .find((n) => n >= 0) ?? -1
      );
    }
    const part = col('part number', 'sku', 'pn', '料号', '产品料号', 'model', '型号'),
      n = col('purchase qty', '采购数量', 'qty', 'quantity', '数量'),
      spec = col('specification', '产品规格');
    const ports = ['Source Device', 'Source Port', 'Destination Device', 'Destination Port'].map((v) =>
      col(v),
    );
    const mapped = ports.every((i) => i >= 0),
      id = col('Link ID');
    const qtyTable = part >= 0 && n >= 0;
    if (!mapped && !qtyTable) return (_cells: Cell[]) => {};
    const fields = (
      [
        ['Source Device', 6],
        ['Source Port', 7],
        ['Source Module', 8],
        ['Destination Device', 9],
        ['Destination Port', 10],
        ['Destination Module', 11],
        ['Speed G', 12],
        ['Cable ID', 13],
        ['Connector', 14],
        ['Length m', 15],
        ['Plane', 2],
        ['Rail', 3],
        ['Source SKU', 18],
        ['Destination SKU', 19],
        ['Cable SKU', 20],
      ] as const
    ).map(([field, i]) => [field, i, col(field)] as const);
    return (cells: Cell[]) => {
      if (++rows > 110000) throw Error('Import up to 110,000 data rows.');
      if (cells.some((v) => typeof v === 'string' && /^\s*[=+@-]/.test(v)))
        throw Error('Formula-like text is not accepted. Import plain values only.');
      if (qtyTable) {
        hasInventory = true;
        const sku = String(cells[part] ?? '').trim(),
          value = Number(cells[n]);
        if (!sku || !String(cells[n] ?? '').trim() || !Number.isSafeInteger(value) || value < 0) {
          note(
            'Critical',
            sku || 'Missing SKU',
            'Expected a part number and a non-negative whole quantity.',
          );
          return;
        }
        if (qty.has(sku)) note('Warning', sku, 'Duplicate row. Quantities were combined.');
        qty.set(sku, (qty.get(sku) ?? 0) + value);
        const match = parts.get(sku);
        if (match && spec >= 0 && cells[spec] !== match.spec)
          note('Warning', sku, 'Specification differs from ' + match.spec);
      }
      if (mapped) {
        const key = String(cells[id] ?? '');
        for (const offset of [0, 2]) {
          const dev = cells[ports[offset]],
            port = cells[ports[offset + 1]];
          if (!dev || !port) {
            note('Critical', key, 'Missing endpoint.');
            continue;
          }
          const used = dev + '/' + port;
          if (seen.has(used)) note('Critical', used, 'Duplicate port assignment.');
          seen.add(used);
        }
        const index = /^LNK-\d+$/.test(key) ? Number(key.slice(4)) - 1 : -1;
        if (!r.edges[index]) {
          note('Insufficient Data', key || 'Port mapping', 'Cannot match link to this design.');
          return;
        }
        if (links.has(key)) note('Critical', key, 'Duplicate link ID.');
        links.add(key);
        const expected = row(r, index);
        for (const [field, i, j] of fields) {
          if (j >= 0 && String(cells[j] ?? '') !== String(expected[i]))
            note('Critical', key, field + ' differs from plan · expected ' + expected[i]);
        }
      }
    };
  }
  function finish(): Audit {
    if (!rows) throw Error('Use Part Number and Purchase Qty headers, or the exported port map format.');
    if (hasInventory) {
      for (const b of r.bom) {
        const value = qty.get(b.sku) ?? 0,
          delta = value - b.purchase;
        note(
          delta < 0 ? 'Critical' : delta > 0 ? 'Optimization' : 'Passed',
          b.sku,
          value + ' imported / ' + b.purchase + ' planned · Δ ' + delta,
        );
        qty.delete(b.sku);
      }
      for (const k of qty.keys()) note('Warning', k, 'No matching SKU in this design.');
    }
    if (links.size !== r.edges.length)
      note(
        'Insufficient Data',
        'Connectivity',
        'No complete port mapping. A parts list cannot establish connectivity.',
      );
    else
      note(
        'Warning',
        'Connectivity',
        'Mapping compared with the current design. Firmware and hardware tests are still required.',
      );
    for (const issue of r.issues)
      note(issue.level === 'Critical' ? 'Critical' : 'Insufficient Data', issue.id, issue.message);
    return { findings, count, rows };
  }
  return { table, finish };
}
export function audit(r: Result, tables: Cell[][][]): Audit {
  const check = createAudit(r);
  for (const rows of tables) {
    if (!rows.length) continue;
    const consume = check.table(rows[0]);
    for (let i = 1; i < rows.length; i++) consume(rows[i]);
  }
  return check.finish();
}
export async function readAudit(file: File, r: Result): Promise<Audit> {
  if (file.size > 32 * 1024 * 1024) throw Error('Maximum file size is 32 MB.');
  if (/\.json$/i.test(file.name)) {
    const project = parseProject(await file.text()),
      other = calculateFabric(project);
    return { ...audit(r, [[['SKU', 'Qty'], ...other.bom.map((b) => [b.sku, b.purchase])]]), project };
  }
  if (/\.csv$/i.test(file.name)) {
    const check = createAudit(r);
    let consume: ReturnType<typeof check.table> | undefined;
    // Papa's string streamer supports chunks at runtime. Its public types
    // list these options only for files and remote downloads.
    const options = {
      skipEmptyLines: 'greedy' as const,
      chunkSize: 256 * 1024,
      chunk({ data, errors }: Papa.ParseResult<string[]>) {
        if (errors.length) throw Error('Invalid CSV · ' + errors[0].message);
        for (const line of data) {
          if (consume) consume(line);
          else consume = check.table(line);
        }
      },
    };
    Papa.parse<string[]>(await file.text(), options);
    return check.finish();
  }
  if (!/\.xlsx$/i.test(file.name)) throw Error('Choose CSV, XLSX or a project JSON file.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  preflight(bytes);
  const { default: Excel } = await import('exceljs');
  const book = new Excel.Workbook();
  await book.xlsx.load(bytes.buffer as ArrayBuffer);
  const check = createAudit(r);
  for (const sheet of book.worksheets) {
    if (/^07 Spare Parts/.test(sheet.name)) continue;
    let consume: ReturnType<typeof check.table> | undefined,
      n = 0;
    sheet.eachRow((record) => {
      const values: Cell[] = [];
      record.eachCell((cell, i) => {
        if (i > 128 || n > 110001) throw Error('Workbook exceeds import limits.');
        if (cell.type === Excel.ValueType.Formula || cell.hyperlink) throw Error('Import values only.');
        values[i - 1] = cell.text;
      });
      n++;
      if (consume) consume(values);
      else consume = check.table(values);
    });
  }
  return check.finish();
}

function preflight(bytes: Uint8Array) {
  let size = 0;
  const entries = unzipSync(bytes, {
    filter: (e) => {
      size += e.originalSize;
      if (size > 130 * 1024 * 1024 || /vba|externalLinks|embeddings|activeX|\.bin$/i.test(e.name))
        throw Error('Use a plain workbook without embedded objects, macros or external links.');
      return /\.(xml|rels)$/i.test(e.name);
    },
  });
  for (const data of Object.values(entries))
    if (
      /<(?:\w+:)?f[\s/>]|TargetMode\s*=\s*["']External|<!DOCTYPE|<!ENTITY|macroEnabled/i.test(
        strFromU8(data),
      )
    )
      throw Error('Remove formulas, macros and external links before import.');
}
