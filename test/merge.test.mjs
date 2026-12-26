import test from 'node:test'; import assert from 'node:assert/strict';
import { Model } from '../app/model.js'; import { combine, readBackup } from '../app/merge.js';
const file = (m) => readBackup(JSON.stringify({ app: 'cupboard', data: m.dump() })).data;
const phone = (name, from) => { const m = new Model(undefined, name); if (from) m.load(file(from)); return m; };
const take = (m, other, how = 'add') => { const r = combine(m.dump(), file(other), how); m.load(r.data); return r; };
const buy = (m, what, n = 1, date = '2026-12-01', place) => { const p = /^\d+$/.test(what) ? m.scanned(what) : m.named(what); m.addToCart(p.id, n); if (place) m.placeCart(p.id, place); m.putAway(date); return p.id; };
const seen = (m) => m.shelves().flatMap((s) => s.rows.flatMap((r) => r.lots.map((l) => [m.placeName(s.place) ?? '-', r.product.name || r.product.code, l.date, l.qty].join('|')))).sort();
const count = (m) => m.inStock().reduce((n, l) => n + l.qty, 0);

test('what one phone used up does not come back from the other', () => {
  const a = phone('a'); a.addPlace('Fridge'); const milk = buy(a, 'Milk', 2); const b = phone('b', a);
  a.takeOut(milk); a.takeOut(milk); buy(b, 'Eggs'); const r = take(a, b); assert.deepEqual([r.added, r.removed], [1, 0]); assert.deepEqual(seen(a), ['-|Eggs|2026-12-01|1']);
  const s = take(b, a); assert.deepEqual([s.added, s.removed], [0, 2]); assert.deepEqual(seen(b), seen(a));
});
test('both taking from the same pack adds up, and merging again changes nothing', () => {
  const a = phone('a'), rice = buy(a, 'Rice', 5), b = phone('b', a);
  a.takeOut(rice); b.takeOut(rice); b.takeOut(rice); take(a, b); assert.equal(count(a), 2);
  assert.deepEqual([take(a, b).added, take(a, b).removed], [0, 0]); assert.equal(count(a), 2); take(b, a); assert.equal(count(b), 2);
});
test('taking out more than there was stops at none, and more can be added', () => {
  const a = phone('a'), rice = buy(a, 'Rice', 1), b = phone('b', a); a.takeOut(rice); b.takeOut(rice); take(a, b); assert.equal(count(a), 0);
  const [lot] = a.lots.values(); a.setLot(lot.id, 2); assert.equal(count(a), 2);
});
test('two phones that never met: one Fridge, one kind of Bananas', () => {
  const a = phone('a'), b = phone('b'); const fa = a.addPlace('Fridge').value, fb = b.addPlace('fridge').value; b.addPlace('Shed');
  buy(a, 'Bananas', 1, '2026-12-01', fa); buy(b, 'bananas', 2, '2026-12-03', fb); buy(b, '0737628064502', 1, '2026-12-03', fb);
  take(a, b); take(b, a); assert.deepEqual(a.placeList().map((p) => p.name.toLowerCase()).sort(), ['fridge', 'shed']); assert.equal(a.known().length, 2); assert.equal(count(a), 4); assert.deepEqual(seen(a), seen(b));
  assert.equal(a.usual(a.named('Bananas').id), a.placeList().find((p) => /fridge/i.test(p.name)).id);
});
test('a renamed place stays one place when an old list arrives', () => {
  const a = phone('a'), b = phone('b'); a.addPlace('Garage'); b.addPlace('Garage'); take(a, b); a.renamePlace(a.placeList()[0].id, 'Shed'); take(b, a); take(a, b);
  assert.deepEqual(a.placeList().map((p) => p.name), ['Shed']); assert.deepEqual(b.placeList().map((p) => p.name), ['Shed']);
});
test('the later change of name, usual place, date and location wins; moving and using combine', () => {
  const a = phone('a'), f = a.addPlace('Fridge').value, g = a.addPlace('Garage').value, tea = buy(a, 'Tea', 3, '2026-12-01', f), b = phone('b', a);
  a.moveLot(a.stock(tea)[0].id, 3, g); b.takeOut(tea); take(a, b); take(b, a); assert.deepEqual(seen(a), ['Garage|Tea|2026-12-01|2']); assert.deepEqual(seen(b), seen(a)); assert.equal(b.usual(tea), g);
  a.rename(tea, 'Green tea'); b.redate(b.stock(tea)[0].id, '2026-12-09'); take(a, b); take(b, a); assert.deepEqual(seen(b), ['Garage|Green tea|2026-12-09|2']); assert.deepEqual(seen(a), seen(b));
});
test('a removed place stays removed', () => {
  const a = phone('a'), f = a.addPlace('Fridge').value; buy(a, 'Tea', 1, '2026-12-01', f); const b = phone('b', a); a.removePlace(f); take(a, b); assert.equal(a.placeList().length, 0); take(b, a); assert.equal(b.placeList().length, 0); assert.deepEqual(seen(b), ['-|Tea|2026-12-01|1']);
});
test('the same groceries scanned on both phones: asked, then counted once', () => {
  const make = () => { const a = phone('a'), b = phone('b'), f = b.addPlace('Fridge').value; buy(a, '0737628064502', 2); buy(b, '0737628064502', 3, '2026-12-01', f); buy(b, 'Eggs'); return [a, b]; };
  let [a, b] = make(); assert.equal(combine(a.dump(), file(b)).twins.length, 1); assert.equal(combine(a.dump(), file(b), 'add').twins.length, 0);
  let r = take(a, b, 'once'); assert.deepEqual([r.added, r.removed], [2, 0]); assert.equal(count(a), 4); assert.ok(seen(a).some((s) => s.startsWith('Fridge|')));
  assert.equal(combine(b.dump(), file(a)).twins.length, 0, 'not asked again'); take(b, a); assert.deepEqual(seen(b), seen(a));
  [a, b] = make(); const oldA = file(a), oldB = file(b); // both send first and both merge
  a.load(combine(a.dump(), oldB, 'once').data); b.load(combine(b.dump(), oldA, 'once').data); take(a, b); take(b, a); assert.equal(count(a), 4); assert.deepEqual(seen(a), seen(b));
  [a, b] = make(); take(a, b, 'add'); take(b, a); assert.equal(count(a), 6); assert.deepEqual(seen(a), seen(b));
});
test('the cart is not shared', () => { const a = phone('a'), b = phone('b'); a.addToCart(a.named('Tea').id); b.addToCart(b.named('Jam').id); b.addToCart(b.named('tea').id, 4); take(a, b); assert.equal(a.cartCount(), 1); assert.equal(a.product([...a.cart.keys()][0]).name.toLowerCase(), 'tea'); });
test('something forgotten here but in stock there is known again', () => {
  const a = phone('a'), jam = buy(a, 'Jam'), b = phone('b', a); a.takeOut(jam); a.forget(jam); assert.equal(a.product(jam), undefined); buy(b, 'Jam', 1, '2026-12-05'); take(a, b); assert.deepEqual(seen(a), ['-|Jam|2026-12-05|1']); take(b, a); assert.deepEqual(seen(b), seen(a));
});
test('lists from version 1 of the app still open, and merge', () => {
  const v1 = { products: [{ id: 'x', code: null, name: 'Tea', brand: '', size: '', named: true, lookup: 'none', place: null }], cart: [], lots: [{ id: 'l', product: 'x', qty: 3, date: '2026-12-01', place: null }], places: [] }, open = () => readBackup(JSON.stringify({ app: 'cupboard', version: 1, data: v1 })).data;
  const a = phone('a'), b = phone('b'); a.load(open()); b.load(v1); a.takeOut('x'); b.takeOut('x'); take(a, b); assert.equal(count(a), 1);
});
test('random use on three phones always ends the same everywhere, with the right count', () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return Math.floor(seed / 4294967296 * n); };
  for (let round = 0; round < 150; round++) {
    const ps = ['a', 'b', 'c'].map((n) => phone(n)); let bought = 0, used = 0;
    for (const m of ps) for (const n of ['Fridge', 'Garage']) m.addPlace(n);
    for (let i = 0; i < 60; i++) {
      const m = ps[rnd(3)], places = m.placeList(), where = places[rnd(places.length)]?.id ?? null, lots = m.inStock(), lot = lots[rnd(lots.length)];
      switch (rnd(9)) {
        case 0: case 1: case 2: { const n = 20 + rnd(3); buy(m, ['Tea', 'Jam', 'Rice', '96385074'][rnd(4)], n, `2026-12-0${1 + rnd(4)}`, where ?? undefined); bought += n; break; }
        case 3: case 4: if (lot) { m.takeOut(lot.product); used++; } break;
        case 5: if (lot) m.moveLot(lot.id, lot.qty, where); break;
        case 6: if (lot) m.redate(lot.id, `2026-12-0${1 + rnd(4)}`); break;
        case 7: if (places.length) m.renamePlace(places[0].id, ['Shed', 'Fridge', 'Attic'][rnd(3)]); break;
        case 8: take(m, ps[rnd(3)]); break;
      }
    }
    for (let k = 0; k < 2; k++) for (const x of ps) for (const y of ps) if (x !== y) take(x, y);
    assert.deepEqual(seen(ps[1]), seen(ps[0]), `round ${round}`); assert.deepEqual(seen(ps[2]), seen(ps[0]), `round ${round}`);
    assert.equal(count(ps[0]), bought - used, `count in round ${round}`);
  }
});
