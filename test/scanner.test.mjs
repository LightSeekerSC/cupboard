import test from 'node:test'; import assert from 'node:assert/strict';
globalThis.document = { createElement: () => ({}) };
const { Gate } = await import('../app/scanner.js');
test('a package held in view counts once', () => {
  const g = new Gate(); let n = 0;
  for (let t = 0; t < 10000; t += 100) if (g.see(t % 700 ? { code: 'A' } : null, t)) n++;
  assert.equal(n, 1);
});
test('it counts again after leaving, and a different one counts at once', () => {
  const g = new Gate(), hits = [];
  for (const [t, c] of [[0, 'A'], [100, 'A'], [200, 'B'], [300, 'B'], [2400, null], [2600, null], [2800, null], [3000, 'A'], [3100, 'A']]) if (g.see(c && { code: c }, t)) hits.push(c);
  assert.deepEqual(hits, ['A', 'B', 'A']);
});
test('a single misread is ignored', () => { const g = new Gate(); assert.equal(g.see({ code: 'X' }, 0), null); assert.equal(g.see({ code: 'A' }, 100), null); assert.equal(g.see({ code: 'A' }, 200), 'A'); });
test('a slow phone, one look every 3 seconds, still counts once', () => {
  const g = new Gate(); let n = 0;
  for (let t = 0; t < 30000; t += 3000) if (g.see({ code: 'A' }, t)) n++;
  assert.equal(n, 1);
});
test('weak reads and short barcodes need more agreement', () => {
  const looks = (read) => { const g = new Gate(); for (let n = 1; n < 30; n++) if (g.see({ code: 'A', ...read }, n * 100)) return n; };
  assert.equal(looks({ lines: 9 }), 2); assert.equal(looks({ lines: 1 }), 5); assert.equal(looks({ lines: 9, short: true }), 3); assert.equal(looks({ lines: 1, short: true }), 12);
});
