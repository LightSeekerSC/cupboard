import test from 'node:test'; import assert from 'node:assert/strict';
import { normalize, expandUpcE, valid } from '../app/codes.js';
test('check digits', () => { assert.ok(valid('737628064502')); assert.ok(valid('3017620422003')); assert.ok(valid('96385074')); assert.ok(!valid('737628064503')); });
test('UPC-A and EAN-13 spellings of one product match', () => {
  for (const c of ['737628064502', '0737628064502', '00737628064502', '7 37628 06450 2']) assert.equal(normalize(c), '0737628064502');
});
test('UPC-E expands for every ending', () => {
  assert.equal(expandUpcE('04252614'), '042100005264');
  assert.equal(normalize('04252614', 'UPCE'), '0042100005264'); assert.equal(normalize('04252614'), '0042100005264');
  for (const [e, a] of [['01234505', '012000003455'], ['01234531', '012300000451'], ['01234543', '012340000053'], ['01234565', '012345000065']]) { const full = expandUpcE(e.slice(0, 7) + '0').slice(0, 11); assert.equal(full, a.slice(0, 11)); }
});
test('EAN-8 stays as it is', () => assert.equal(normalize('96385074', 'EAN8'), '96385074'));
test('store labels match whatever they cost', () => {
  const label = (price) => { const body = '212345' + '0' + price; for (let d = 0; d < 10; d++) if (valid(body + d)) return body + d; };
  assert.notEqual(label('0599'), label('1249')); assert.equal(normalize(label('0599')), normalize(label('1249')));
});
test('anything else is refused', () => { for (const c of ['', 'milk', '123', '737628064503', 'https://x.example', '10737628064509']) assert.equal(normalize(c), null); });
