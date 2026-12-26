// Keeps everything in this phone's own database.
import { STORES } from './model.js';
let opening;
const open = () => opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('cupboard', 1);
  r.onupgradeneeded = () => { for (const s of STORES) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; r.result.onclose = () => { opening = null; }; ok(r.result); };
  r.onerror = () => { opening = null; no(r.error); };
});
async function tx(mode, work) {
  const t = (await open()).transaction(STORES, mode);
  const finished = new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
  const out = work(t); await finished; return out;
}
export async function readAll() {
  const reads = await tx('readonly', (t) => STORES.map((s) => t.objectStore(s).getAll()));
  return Object.fromEntries(STORES.map((s, i) => [s, reads[i].result]));
}
export const write = (changes) => tx('readwrite', (t) => { for (const { store, id, record } of changes) { const o = t.objectStore(store); if (record) o.put(record); else o.delete(id); } });
export const replaceAll = (data) => tx('readwrite', (t) => { for (const s of STORES) { const o = t.objectStore(s); o.clear(); for (const r of data[s]) o.put(r); } });
