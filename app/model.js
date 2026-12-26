// Everything the app knows, and the rules for changing it. No screen or storage code here, so it can be tested on its own.
//   products: { id, code, name, brand, size, named, lookup, place }   place = the usual place, used for new purchases
//   cart:     { id (product), qty, at, place? }                       place only when it differs from the usual one, this time
//   lots:     { id, product, qty, date, place, in, out }              things bought on one day and kept in one place
//   places:   { id, name, order }
// So that two phones can be merged later (merge.js), some things are kept that the screens never show:
//   in, out:  how many each phone has put in and taken out, { phone: number }. qty is worked out from them.
//             A lot that is used up stays, with qty 0. Otherwise the other phone would bring it back.
//   at:       when a field was last changed by a person, { field: time }. The later change wins.
//   gone, to: removed, and which record took over, when two phones each had their own "Fridge".
export const STORES = ['products', 'cart', 'lots', 'places'];
const newId = () => crypto.randomUUID();
export const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

const pad = (n) => String(n).padStart(2, '0');
export const day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isDay = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s));
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);

const total = (o) => Object.values(o).reduce((n, v) => n + v, 0);
/** Works out qty. Lists from version 1 of the app only had qty. */
export function counted(lot) {
  const { qty, in: put = { 0: qty }, out = {} } = lot;
  return { ...lot, in: put, out, qty: Math.max(0, total(put) - total(out)) };
}

export class Model {
  #log = null;
  /** @param save receives [{ store, id, record }] after each change; record is undefined when it was removed */
  constructor(save = async () => {}, phone = 'this') { this.save = save; this.phone = phone; for (const s of STORES) this[s] = new Map(); }
  load(data) { for (const s of STORES) this[s] = new Map((data[s] ?? []).map((r) => [r.id, s === 'lots' ? counted(r) : r])); }
  dump() { return Object.fromEntries(STORES.map((s) => [s, [...this[s].values()]])); }

  // ---------- changing things ----------
  /** Runs a change as one unit: all of it is saved, or none. @returns { value, saved, undo } */
  act(work) {
    if (this.#log) return { value: work() };
    const log = this.#log = new Map();
    let value;
    try { value = work(); } catch (e) {
      for (const { store, id, before } of log.values()) before ? this[store].set(id, before) : this[store].delete(id);
      throw e;
    } finally { this.#log = null; }
    const changes = [...log.values()].map((c) => ({ ...c, after: this[c.store].get(c.id) }));
    const saved = changes.length ? this.save(changes.map(({ store, id, after }) => ({ store, id, record: after }))) : Promise.resolve();
    return { value, saved, undo: () => this.act(() => changes.forEach((c) => this.#revert(c))) };
  }
  #revert({ store, id, before, after }) {
    if (!before) { if (store !== 'products') this.#del(store, id); return; } // a product stays known, in case its name has arrived since
    const now = this[store].get(id);
    if (!now || !after) return this.#put(store, before);
    const back = { ...now }; // only put back what this change touched
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (before[k] !== after[k]) { if (k in before) back[k] = before[k]; else delete back[k]; }
    this.#put(store, back);
  }
  #note(store, id) { const k = `${store} ${id}`; if (!this.#log.has(k)) this.#log.set(k, { store, id, before: this[store].get(id) }); }
  #put(store, record) { this.#note(store, record.id); this[store].set(record.id, record); return record; }
  #del(store, id) { this.#note(store, id); this[store].delete(id); }
  #set(store, id, patch) { return this.#put(store, { ...this[store].get(id), ...patch }); }
  /** A change made by a person: remembers when, always later than the change before it, even if the clock is off. */
  #edit(store, id, patch, ...fields) {
    const old = this[store].get(id) ?? {}, at = { ...old.at };
    for (const f of fields) at[f] = Math.max(Date.now(), (at[f] ?? 0) + 1);
    return this.#put(store, { ...old, ...patch, id, at });
  }
  #count(id, qty) {
    const l = this.lots.get(id), side = qty > l.qty ? 'in' : 'out', by = Math.abs(qty - (side === 'in' ? total(l.in) - total(l.out) : l.qty));
    if (qty !== l.qty) this.#put('lots', counted({ ...l, [side]: { ...l[side], [this.phone]: (l[side][this.phone] ?? 0) + by } }));
  }

  // ---------- products ----------
  product(id) { const p = this.products.get(id); return p?.gone ? undefined : p; }
  known() { return [...this.products.values()].filter((p) => !p.gone); }
  /** Finds or makes the product for a barcode. */
  scanned(code, lookup = 'wait') {
    const old = this.products.get(code), fresh = { code, name: '', brand: '', size: '', named: false, lookup, place: null };
    if (!old) return this.act(() => this.#put('products', { id: code, ...fresh })).value;
    return old.gone ? this.act(() => this.#edit('products', code, { ...fresh, gone: false }, 'gone')).value : old;
  }
  /** Finds or makes a product without a barcode, such as loose fruit. */
  named(name) {
    name = name.trim();
    const hits = this.known().filter((p) => same(p.name, name));
    return hits.find((p) => this.stock(p.id).length || this.cart.has(p.id)) ?? hits[0]
      ?? this.act(() => this.#put('products', { id: newId(), code: null, name, brand: '', size: '', named: true, lookup: 'none', place: null })).value;
  }
  rename(id, name) { return this.act(() => { if (name.trim()) this.#edit('products', id, { name: name.trim(), named: true }, 'name'); }); }
  /** What the product database said. A name typed by hand always wins. */
  described(id, found) {
    return this.act(() => {
      const p = this.product(id);
      if (!p) return;
      this.#set('products', id, found ? { lookup: 'ok', brand: found.brand, size: found.size, ...(p.named ? {} : { name: found.name }) } : { lookup: 'none' });
    });
  }
  setUsual(id, place) { return this.act(() => { this.#edit('products', id, { place }, 'place'); }); }
  usual(id) { return this.#real(this.product(id)?.place); }
  forget(id) { return this.act(() => { if (!this.cart.has(id) && !this.stock(id).length) this.#edit('products', id, { gone: true, place: null }, 'gone', 'place'); }); }
  /** Drops leftovers of undone scans and typos: nothing in stock, no usual place, and no name worth keeping. */
  prune() {
    return this.act(() => {
      const used = new Set([...this.cart.keys(), ...[...this.lots.values()].map((l) => l.product)]);
      for (const p of this.known()) if (!used.has(p.id) && !this.#real(p.place) && !(p.code && p.name)) this.#del('products', p.id);
    });
  }
  #real(place) { const p = this.places.get(place); return p && !p.gone ? place : null; }

  // ---------- cart ----------
  cartLines() { return [...this.cart.values()].sort((a, b) => b.at - a.at); }
  cartCount() { return [...this.cart.values()].reduce((n, l) => n + l.qty, 0); }
  cartPlace(id) { const l = this.cart.get(id); return this.#real(l && 'place' in l ? l.place : this.product(id)?.place); }
  addToCart(id, n = 1) { return this.act(() => { const l = this.cart.get(id); this.#put('cart', { ...(l ?? { id }), qty: (l?.qty ?? 0) + n, at: Date.now() }); }); }
  setCart(id, qty) { return this.act(() => { if (qty > 0) this.#set('cart', id, { qty }); else this.#del('cart', id); }); }
  placeCart(id, place, remember = true) {
    return this.act(() => {
      const { place: _, ...line } = this.cart.get(id);
      if (remember || !this.usual(id)) { this.setUsual(id, place); this.#put('cart', line); } else this.#put('cart', { ...line, place });
    });
  }
  /** Done shopping: everything in the cart goes into the cupboard with this date. */
  putAway(date) {
    if (!isDay(date)) throw new Error('A date is needed');
    return this.act(() => {
      let n = 0;
      for (const l of [...this.cart.values()]) { this.#stockUp(l.id, l.qty, date, this.cartPlace(l.id)); this.#del('cart', l.id); n += l.qty; }
      return n;
    });
  }

  // ---------- cupboard ----------
  /** Everything that is really there. */
  inStock() { return [...this.lots.values()].filter((l) => l.qty > 0); }
  #stockUp(product, qty, date, place) {
    const match = this.inStock().find((l) => l.product === product && l.date === date && this.#real(l.place) === place);
    if (match) this.#count(match.id, match.qty + qty); else this.#put('lots', counted({ id: newId(), product, date, place, in: { [this.phone]: qty }, out: {} }));
  }
  /** Oldest first. */
  stock(product) { return this.inStock().filter((l) => l.product === product).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)); }
  lotPlace(l) { return this.#real(l.place); }
  /** Takes out the oldest one, optionally only from one place. value = the lot it came from, or null if there was none. */
  takeOut(product, place) {
    return this.act(() => {
      const lot = this.stock(product).find((l) => place === undefined || this.lotPlace(l) === place);
      if (!lot) return null;
      this.#count(lot.id, lot.qty - 1);
      return lot;
    });
  }
  setLot(id, qty) { return this.act(() => this.#count(id, Math.max(0, qty))); }
  redate(id, date) { return this.act(() => { const l = this.lots.get(id); if (isDay(date) && date !== l.date) this.#shift(l, l.qty, { date }, 'date'); }); }
  /** Changes the day or place of some of a lot. A whole lot stays its own lot, even next to one just like it: if two phones
   *  both poured it into another one before they were merged, it would count twice. The shelves show such lots as one. */
  #shift(l, n, patch, field) {
    const to = { date: l.date, place: this.lotPlace(l), ...patch };
    if (n >= l.qty) return this.#edit('lots', l.id, patch, field);
    this.#count(l.id, l.qty - n); this.#stockUp(l.product, n, to.date, to.place);
  }
  moveLot(id, n, place, remember = true) {
    return this.act(() => {
      const l = this.lots.get(id);
      if (remember || !this.usual(l.product)) this.setUsual(l.product, place);
      if (this.lotPlace(l) === place) return;
      this.#shift(l, Math.min(n, l.qty), { place }, 'place');
    });
  }

  // ---------- places ----------
  placeList() { return [...this.places.values()].filter((p) => !p.gone).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)); }
  placeName(id) { return this.places.get(this.#real(id))?.name ?? null; }
  addPlace(name) {
    return this.act(() => {
      const old = this.placeList().find((p) => same(p.name, name));
      return (old ?? this.#put('places', { id: newId(), name: name.trim(), order: Math.max(-1, ...this.placeList().map((p) => p.order)) + 1 })).id;
    });
  }
  /** value = false when another place already has that name */
  renamePlace(id, name) {
    return this.act(() => {
      if (!name.trim() || this.placeList().some((p) => p.id !== id && same(p.name, name))) return false;
      this.#edit('places', id, { name: name.trim() }, 'name'); return true;
    });
  }
  shiftPlace(id, by) {
    return this.act(() => {
      const list = this.placeList(), i = list.findIndex((p) => p.id === id), [p] = list.splice(i, 1);
      list.splice(Math.max(0, i + by), 0, p);
      list.forEach((q, order) => { if (q.order !== order) this.#edit('places', q.id, { order }, 'order'); });
    });
  }
  /** Its things stay in the cupboard, without a place. */
  removePlace(id) { return this.act(() => { this.#edit('places', id, { gone: true }, 'gone'); }); }

  // ---------- looking ----------
  matches(p, query) { const text = `${p.name} ${p.brand} ${p.size} ${p.code ?? ''}`.toLowerCase(); return query.toLowerCase().split(/\s+/).every((w) => text.includes(w)); }
  /** @returns [{ place, rows: [{ product, lots, qty }] }] in the order of the places; things without a place come first */
  shelves({ query = '', place, sort = 'oldest' } = {}) {
    const groups = new Map([null, ...this.placeList().map((p) => p.id)].map((id) => [id, new Map()]));
    for (const l of this.inStock()) {
      const at = this.lotPlace(l), product = this.product(l.product);
      if (!product || (place !== undefined && at !== place) || !this.matches(product, query)) continue;
      const rows = groups.get(at);
      if (!rows.has(l.product)) rows.set(l.product, { product, lots: [], qty: 0 });
      const row = rows.get(l.product); row.lots.push(l); row.qty += l.qty;
    }
    const byName = (a, b) => (a.product.name || '~').localeCompare(b.product.name || '~');
    return [...groups].filter(([, rows]) => rows.size).map(([id, rows]) => {
      for (const r of rows.values()) { // one line per day, also when two phones each had some
        const days = new Map(); for (const l of r.lots) days.set(l.date, (days.get(l.date) ?? 0) + l.qty);
        r.lots = [...days].map(([date, qty]) => ({ date, qty })).sort((a, b) => a.date.localeCompare(b.date));
      }
      return { place: id, rows: [...rows.values()].sort((a, b) => (sort === 'oldest' && a.lots[0].date.localeCompare(b.lots[0].date)) || byName(a, b)) };
    });
  }
  /** Known things that are not in the cupboard right now. */
  usedUp(query) { return this.known().filter((p) => p.name && this.matches(p, query) && !this.stock(p.id).length).sort((a, b) => a.name.localeCompare(b.name)); }
}

