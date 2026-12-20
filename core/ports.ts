import type { Result } from './engine.js';
import { row } from './report.js';

// Retain one query's matches. IDs are sequential in the physical plan,
// and module links are recorded in row order, including shared cages.
export function portSearch(r: Result) {
  let last = '',
    indices: number[] = [];
  function matches(query: string) {
    const exact = /^(lnk|cbl|trx)-([1-9]\d*) $/.exec(query);
    if (exact) {
      const index = Number(exact[2]) - 1;
      if (!Number.isSafeInteger(index)) return [];
      return exact[1] === 'trx'
        ? (r.modules[index]?.links ?? []).map((id) => Number(id.slice(4)) - 1)
        : r.edges[index]
          ? [index]
          : [];
    }
    if (last && query.startsWith(last)) return indices;
    return r.edges.keys();
  }
  return (text: string, start: number, request: number) => {
    const query = text.toLowerCase();
    if (query !== last) {
      const next: number[] = [];
      if (query) {
        const prefix = /^(lnk|cbl|trx)-\d*$/.test(query) ? query.toUpperCase() : '';
        for (const i of matches(query)) {
          const e = r.edges[i];
          if (
            prefix &&
            !e.id.startsWith(prefix) &&
            !r.cables[i].id.startsWith(prefix) &&
            !e.a.module.startsWith(prefix) &&
            !e.b.module.startsWith(prefix)
          )
            continue;
          if (row(r, i).join(' ').toLowerCase().includes(query)) next.push(i);
        }
      }
      indices = next;
      last = query;
    }
    const count = query ? indices.length : r.edges.length;
    const rows = Array.from({ length: Math.min(42, Math.max(0, count - start)) }, (_, i) =>
      row(r, query ? indices[start + i] : start + i),
    );
    return { rows, count, start, request };
  };
}
