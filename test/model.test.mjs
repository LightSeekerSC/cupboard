import test from 'node:test'; import assert from 'node:assert/strict';
import { Model, day, daysBetween } from '../app/model.js'; import { readBackup } from '../app/merge.js';
import { parse } from '../app/lookup.js';
const make = () => {
  const disk = new Map();
  const m = new Model(async (cs) => { for (const { store, id, record } of cs) record ? disk.set(store + id, record) : disk.delete(store + id); });
  const [fridge, garage] = ['Fridge', 'Garage'].map((n) => m.addPlace(n).value);
  const milk = m.scanned('0737628064502').id;
  const same = () => assert.deepEqual([...disk.values()].map((r) => r.id).sort(), Object.values(m.dump()).flat().map((r) => r.id).sort());
  return { m, disk, fridge, garage, milk, same };
};
test('shopping: cart goes to the cupboard with a date', () => {
  const { m, fridge, milk, same } = make();
  m.addToCart(milk); m.addToCart(milk); m.placeCart(milk, fridge);
  assert.equal(m.cartCount(), 2); assert.equal(m.putAway('2026-12-01').value, 2);
  assert.equal(m.cart.size, 0);
  const [l] = m.stock(milk); assert.deepEqual([l.qty, l.date, l.place], [2, '2026-12-01', fridge]); same();
});
test('buying again uses the previous place, unless changed', () => {
  const { m, fridge, garage, milk } = make();
  m.addToCart(milk); m.placeCart(milk, fridge); m.putAway('2026-12-01');
  m.addToCart(milk); assert.equal(m.cartPlace(milk), fridge);
  m.placeCart(milk, garage, false); assert.equal(m.cartPlace(milk), garage); assert.equal(m.usual(milk), fridge);
  m.putAway('2026-12-05'); m.addToCart(milk); assert.equal(m.cartPlace(milk), fridge, 'this-time-only does not stick');
  m.setUsual(milk, garage); assert.equal(m.cartPlace(milk), garage);
  assert.deepEqual(m.stock(milk).map((l) => l.place), [fridge, garage], 'things already put away stay where they are');
});
test('the first place chosen becomes the usual one, wherever it was chosen', () => {
  const { m, fridge, garage, milk } = make();
  m.addToCart(milk); m.placeCart(milk, fridge, false); assert.equal(m.usual(milk), fridge);
  const eggs = m.named('Eggs').id; m.addToCart(eggs); m.putAway('2026-12-01'); assert.equal(m.stock(eggs)[0].place, null);
  m.moveLot(m.stock(eggs)[0].id, 1, garage, false); assert.equal(m.usual(eggs), garage);
});
test('taking out uses the oldest first and can be undone', () => {
  const { m, milk, same } = make();
  m.addToCart(milk); m.putAway('2026-12-09'); m.addToCart(milk, 2); m.putAway('2026-12-02');
  const took = m.takeOut(milk); assert.equal(took.value.date, '2026-12-02');
  m.takeOut(milk); assert.deepEqual(m.stock(milk).map((l) => l.date), ['2026-12-09']);
  const last = m.takeOut(milk); assert.equal(m.stock(milk).length, 0); assert.equal(m.takeOut(milk).value, null);
  last.undo(); assert.equal(m.stock(milk)[0].date, '2026-12-09'); same();
});
test('taking out can be limited to one place', () => {
  const { m, fridge, garage, milk } = make();
  m.addToCart(milk); m.placeCart(milk, garage); m.putAway('2026-12-01'); m.addToCart(milk); m.placeCart(milk, fridge); m.putAway('2026-12-05');
  assert.equal(m.takeOut(milk, fridge).value.date, '2026-12-05'); assert.equal(m.stock(milk)[0].place, garage);
});
test('moving some, then back', () => {
  const { m, fridge, garage, milk } = make();
  m.addToCart(milk, 3); m.placeCart(milk, fridge); m.putAway('2026-12-01');
  m.moveLot(m.stock(milk)[0].id, 1, garage, false);
  assert.deepEqual(m.stock(milk).map((l) => [l.place, l.qty]).sort((a, b) => a[1] - b[1]), [[garage, 1], [fridge, 2]]); assert.equal(m.usual(milk), fridge);
  m.moveLot(m.stock(milk).find((l) => l.place === garage).id, 1, fridge); assert.deepEqual(m.shelves()[0].rows[0].lots, [{ date: '2026-12-01', qty: 3 }]);
});
test('changing a date shows as one with the same day', () => {
  const { m, milk } = make();
  m.addToCart(milk); m.putAway('2026-12-01'); m.addToCart(milk); m.putAway('2026-12-02');
  m.redate(m.stock(milk)[0].id, '2026-12-02'); assert.deepEqual(m.shelves()[0].rows[0].lots, [{ date: '2026-12-02', qty: 2 }]);
  m.redate(m.stock(milk)[0].id, ''); assert.equal(m.stock(milk)[0].date, '2026-12-02');
});
test('undoing "put away" refills the cart but keeps a name that arrived since', () => {
  const { m, fridge, milk, same } = make();
  m.addToCart(milk, 2); m.placeCart(milk, fridge); const done = m.putAway('2026-12-01');
  m.described(milk, { name: 'Milk', brand: 'Dairy', size: '1 gal' }); done.undo();
  assert.equal(m.cart.get(milk).qty, 2); assert.equal(m.lots.size, 0); assert.equal(m.product(milk).name, 'Milk'); same();
});
test('a typed name beats the database', () => {
  const { m, milk } = make();
  m.rename(milk, 'Our milk'); m.described(milk, { name: 'Lait', brand: 'X', size: '' }); assert.equal(m.product(milk).name, 'Our milk'); assert.equal(m.product(milk).brand, 'X');
});
test('removing a place keeps its things, and undo puts them back', () => {
  const { m, fridge, milk } = make();
  m.addToCart(milk); m.placeCart(milk, fridge); m.putAway('2026-12-01');
  const gone = m.removePlace(fridge); assert.equal(m.lotPlace(m.stock(milk)[0]), null); assert.equal(m.usual(milk), null); assert.equal(m.shelves()[0].place, null);
  gone.undo(); assert.equal(m.lotPlace(m.stock(milk)[0]), fridge); assert.equal(m.usual(milk), fridge);
});
test('places: no doubles, renaming, order', () => {
  const { m, fridge, garage } = make();
  assert.equal(m.addPlace(' fridge ').value, fridge); assert.equal(m.renamePlace(garage, 'FRIDGE').value, false); assert.ok(m.renamePlace(garage, 'Shed').value);
  m.shiftPlace(garage, -1); assert.deepEqual(m.placeList().map((p) => p.name), ['Shed', 'Fridge']); m.shiftPlace(garage, -1); assert.equal(m.placeList()[0].name, 'Shed');
});
test('things without a barcode are recognized by name', () => { const { m } = make(); assert.equal(m.named('Bananas').id, m.named(' bananas ').id); });
test('searching, sorting and things used up', () => {
  const { m, fridge, garage, milk } = make(); m.rename(milk, 'Whole Milk');
  const eggs = m.named('Eggs').id;
  m.addToCart(milk); m.placeCart(milk, fridge); m.putAway('2026-12-01'); m.addToCart(eggs); m.placeCart(eggs, fridge); m.putAway('2026-11-01');
  assert.deepEqual(m.shelves()[0].rows.map((r) => r.product.name), ['Eggs', 'Whole Milk']);
  assert.equal(m.shelves({ query: 'milk whole' })[0].rows.length, 1); assert.equal(m.shelves({ place: garage }).length, 0);
  m.takeOut(eggs); assert.deepEqual(m.usedUp('egg').map((p) => p.id), [eggs]);
});
test('a change that fails half-way leaves nothing behind', () => {
  const { m, milk } = make();
  assert.throws(() => m.act(() => { m.addToCart(milk); throw new Error('x'); })); assert.equal(m.cart.size, 0);
  m.addToCart(milk); assert.throws(() => m.putAway('')); assert.equal(m.cartCount(), 1);
});
test('pruning drops only leftovers', () => {
  const { m, milk } = make(); const typo = m.named('Bannas').id, soup = m.scanned('96385074').id; m.rename(soup, 'Soup');
  m.prune(); assert.ok(!m.product(milk)); assert.ok(!m.product(typo)); assert.ok(m.product(soup));
});
test('backups: round trip, and bad files are refused', () => {
  const { m, milk } = make(); m.addToCart(milk); m.putAway('2026-12-01');
  const text = JSON.stringify({ app: 'cupboard', data: m.dump() }), n = new Model(); n.load(readBackup(text).data); assert.deepEqual(n.dump(), m.dump());
  for (const bad of ['x', '{}', '{"app":"cupboard"}', text.replace('"this":1', '"this":"1"'), text.replace('2026-12-01', 'soon')]) assert.throws(() => readBackup(bad));
});
test('days', () => { assert.equal(day(new Date(2026, 0, 5, 23, 59)), '2026-01-05'); assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2); });
test('product database answers', () => {
  assert.deepEqual(parse({ product_name: ' Rice  Noodles ', brands: 'Thai Kitchen, Simply Asia', quantity: '155 g' }), { name: 'Rice Noodles', brand: 'Thai Kitchen', size: '155 g' });
  assert.deepEqual(parse({ product_name: 'Cheerios', product_name_en: 'My Bff', brands: 'Cheerios', quantity: '400 g e' }), { name: 'Cheerios', brand: 'Cheerios', size: '400 g' }); // real answers
  assert.equal(parse({ product_name: '' }), null); assert.equal(parse(undefined), null);
});
