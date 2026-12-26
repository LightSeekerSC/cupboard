// Combines the lists of two phones. Merging the same file twice changes nothing, and it does not matter who merges first:
// once each phone has the other's list, both show the same.
import { STORES, counted, isDay, same } from './model.js';

const max = (a = {}, b = {}) => { const out = { ...a }; for (const k in b) out[k] = Math.max(out[k] ?? 0, b[k]); return out; };
/** The record whose field was changed last. In a tie, one with a value, and then any fixed order that both phones agree on. */
function later(a, b, field, value = (r) => r[field]) {
  const x = a.at?.[field] ?? 0, y = b.at?.[field] ?? 0;
  if (x !== y) return x > y ? a : b;
  return JSON.stringify(value(a) ?? '') >= JSON.stringify(value(b) ?? '') ? a : b;
}
const shared = (a, b) => {
  const out = { id: a.id, at: max(a.at, b.at) }, to = [a.to, b.to].filter(Boolean).sort()[0];
  if (to) return { ...out, gone: true, to };
  if (later(a, b, 'gone', (r) => r.gone ? '' : 'here').gone) out.gone = true;
  return out;
};
const join = {
  products(a, b) {
    const w = a.named !== b.named ? (a.named ? a : b) : later(a, b, 'name'), o = w === a ? b : a, both = [a.lookup, b.lookup];
    return { ...shared(a, b), code: a.code ?? b.code, name: w.name || o.name, brand: w.brand || o.brand, size: w.size || o.size, named: a.named || b.named, lookup: ['ok', 'none', 'wait'].find((l) => both.includes(l)), place: later(a, b, 'place').place };
  },
  places: (a, b) => ({ ...shared(a, b), name: later(a, b, 'name').name, order: later(a, b, 'order').order }),
  lots: (a, b) => counted({ id: a.id, at: max(a.at, b.at), product: a.product, date: later(a, b, 'date').date, place: later(a, b, 'place').place, in: max(a.in, b.in), out: max(a.out, b.out) }),
};
const load = (data) => Object.fromEntries(STORES.map((s) => [s, new Map(data[s].map((r) => [r.id, s === 'lots' ? counted(r) : r]))]));

/** Both phones had their own "Fridge" or "Bananas" before they ever met: keep the one with the lowest id, and point the other to it. */
function unify(map, joiner) {
  const seen = new Map();
  for (const r of [...map.values()].filter((r) => !r.gone && !r.code && r.name).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const key = r.name.trim().toLowerCase(), first = seen.get(key);
    if (!first) { seen.set(key, r.id); continue; }
    map.set(first, joiner(map.get(first), { ...r, id: first })); map.set(r.id, { ...r, gone: true, to: first });
  }
}
const follow = (map, id) => { for (let n = 0; n < 50 && map.get(id)?.to; n++) id = map.get(id).to; return id; };

/**
 * @param mine, theirs lists as Model.dump() gives them. The cart of the other phone is left out.
 * @param twins what to do with the same product and day entered separately on both phones: 'once' or 'add'
 * @returns { data, twins, added, removed }  twins = those that need an answer, if none was given
 */
export function combine(mine, theirs, twins) {
  const a = load(mine), b = load(theirs), out = { cart: new Map() };
  for (const s of ['products', 'places', 'lots']) { out[s] = new Map(a[s]); for (const [id, r] of b[s]) out[s].set(id, a[s].has(id) ? join[s](a[s].get(id), r) : r); }
  unify(out.places, join.places); unify(out.products, join.products);
  const place = (id) => (id == null ? null : follow(out.places, id)), product = (id) => follow(out.products, id);
  for (const p of out.products.values()) if (p.place != null) out.products.set(p.id, { ...p, place: place(p.place) });
  for (const l of out.lots.values()) out.lots.set(l.id, { ...l, product: product(l.product), place: place(l.place) });
  for (const l of a.cart.values()) { const id = product(l.id), old = out.cart.get(id), line = { ...l, id, qty: l.qty + (old?.qty ?? 0) }; if ('place' in l) line.place = place(l.place); out.cart.set(id, line); }

  // The same product and day on both phones, unknown to each other. Only the people know if that is one purchase or two.
  const real = (id) => { const p = out.places.get(id); return p && !p.gone ? id : null; }, live = (from, other) => [...out.lots.values()].filter((l) => l.qty > 0 && from.lots.has(l.id) && !other.lots.has(l.id));
  const ours = live(a, b), pairs = [];
  for (const t of live(b, a)) {
    const i = ours.findIndex((l) => l.product === t.product && l.date === t.date && (real(l.place) === real(t.place) || !real(l.place) || !real(t.place)));
    if (i >= 0) pairs.push([ours.splice(i, 1)[0], t]);
  }
  if (twins === 'once') for (const pair of pairs) {
    // Written down under a name both phones would choose, so it still counts once if both of them do this.
    const [keep, drop] = pair.sort((x, y) => (x.id < y.id ? -1 : 1)), why = `=${drop.id}`;
    out.lots.set(keep.id, counted({ ...keep, place: real(keep.place) ?? drop.place, in: max(keep.in, { [why]: Math.max(0, drop.qty - keep.qty) }) }));
    out.lots.set(drop.id, counted({ ...drop, out: max(drop.out, { [why]: drop.qty }) }));
  }
  // Something forgotten on one phone is needed again if there is still some.
  for (const id of [...[...out.lots.values()].filter((l) => l.qty > 0).map((l) => l.product), ...out.cart.keys()]) { const p = out.products.get(id); if (p?.gone) { const { gone, ...rest } = p; out.products.set(id, rest); } }
  const change = new Map(), tally = (lots, sign) => { for (const l of lots.values()) { const p = product(l.product); change.set(p, (change.get(p) ?? 0) + sign * l.qty); } };
  tally(out.lots, 1); tally(a.lots, -1);
  let added = 0, removed = 0;
  for (const n of change.values()) if (n > 0) added += n; else removed -= n;
  return { data: Object.fromEntries(STORES.map((s) => [s, [...out[s].values()]])), added, removed, twins: twins ? [] : pairs.map(([l]) => ({ name: out.products.get(l.product)?.name ?? '', date: l.date })) };
}

/** Checks a file before it is used, and keeps only what belongs in it. Throws if it is not a list, or is damaged. */
export function readBackup(text) {
  const { app, data, saved } = JSON.parse(text), bad = () => { throw new Error('Not a Cupboard list'); };
  if (app !== 'cupboard' || !STORES.every((s) => Array.isArray(data?.[s]))) bad();
  const str = (v) => (typeof v === 'string' ? v : bad()), id = (v) => str(v) || bad(), ref = (v) => (v == null ? null : id(v)), num = (v) => (Number.isFinite(v) ? v : bad());
  const whole = (v) => (Number.isInteger(v) && v >= 0 ? v : bad()), some = (v) => (whole(v) > 0 ? v : bad()), date = (v) => (isDay(v) ? v : bad());
  const map = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, whole(v)])) : bad());
  const extra = (r) => ({ ...(r.at && { at: map(r.at) }), ...(r.gone && { gone: true }), ...(r.to && { to: id(r.to) }) });
  const out = {
    products: data.products.map((p) => ({ id: id(p?.id), code: ref(p.code), name: str(p.name), brand: str(p.brand), size: str(p.size), named: !!p.named, lookup: ['ok', 'none', 'wait'].includes(p.lookup) ? p.lookup : bad(), place: ref(p.place), ...extra(p) })),
    cart: data.cart.map((l) => ({ id: id(l?.id), qty: some(l.qty), at: num(l.at), ...('place' in l && { place: ref(l.place) }) })),
    lots: data.lots.map((l) => counted({ id: id(l?.id), product: id(l.product), date: date(l.date), place: ref(l.place), ...extra(l), ...(l.in ? { in: map(l.in), out: map(l.out) } : { qty: some(l.qty) }) })),
    places: data.places.map((p) => ({ id: id(p?.id), name: str(p.name), order: num(p.order), ...extra(p) })),
  };
  const known = new Set(out.products.map((p) => p.id));
  if (!out.cart.every((l) => known.has(l.id)) || !out.lots.every((l) => l.qty === 0 || known.has(l.product))) bad();
  return { data: out, saved };
}
