import { Key, keys, Project, project } from '../core/config';
export function download(file: BlobPart, ext: string) {
  const blob = new Blob([file], {
    type:
      ext === 'svg'
        ? 'image/svg+xml'
        : ext.endsWith('csv')
          ? 'text/csv'
          : ext === 'json'
            ? 'application/json'
            : 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = 'GPU-Fabric-Planner-Draft.' + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export { shareHash, fromHash } from '../core/share';
export async function storeDraft(op: 'save' | 'restore' | 'delete', data?: string) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('gpu-fabric-planner', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('drafts');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  return new Promise<string | undefined>((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite'),
      store = tx.objectStore('drafts');
    const req =
      op === 'save' ? store.put(data, 'latest') : op === 'restore' ? store.get('latest') : store.clear();
    tx.oncomplete = () => {
      db.close();
      resolve(req.result as string);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}
export function reset(p: Project, list: Key[]): Project {
  const defaults = project(p.config.preset);
  const config = { ...p.config };
  const fields = list.filter((k) => !p.locks.includes(k));
  for (const k of fields) Object.assign(config, { [k]: defaults.config[k] });
  return {
    ...p,
    config,
    patches: list.length === keys.length ? [] : p.patches,
    custom: p.custom.filter((k) => !fields.includes(k)),
    overrides: list.length === keys.length ? {} : p.overrides,
  };
}
export const fmt = (x: number | null | undefined, missing = '—') =>
  x == null ? missing : x.toLocaleString('en-US', { maximumFractionDigits: 3 });
