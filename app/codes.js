// Turns what a camera or a person reads off a package into one key per product.
const digit = (body) => { // GS1 check digit: weights 3,1,3,1... from the right
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += +body[body.length - 1 - i] * (i % 2 ? 1 : 3);
  return String((10 - sum % 10) % 10);
};
export const valid = (code) => /^(\d{8}|\d{12,14})$/.test(code) && digit(code.slice(0, -1)) === code.at(-1);

/** UPC-E is a UPC-A number with its zeros squeezed out, printed on small packages. */
export function expandUpcE(code) {
  const [n, a, b, c, d, e, f, check] = code;
  const body = f <= '2' ? a + b + f + '0000' + c + d + e : f === '3' ? a + b + c + '00000' + d + e : f === '4' ? a + b + c + d + '00000' + e : a + b + c + d + e + '0000' + f;
  return n + body + check;
}

/** @returns the key a product is stored under, or null if this is not a product barcode */
export function normalize(raw, format = '') {
  let code = String(raw).replace(/[\s-]/g, '');
  if (!/^\d+$/.test(code)) return null;
  if (code.length === 8 && /^[01]/.test(code) && !/ean/i.test(format)) {
    const full = expandUpcE(code);
    if (valid(full)) code = full; else if (/upc/i.test(format)) return null;
  }
  if (!valid(code)) return null;
  if (code.length === 14) { if (code[0] !== '0') return null; code = code.slice(1); }
  if (code.length === 12) code = '0' + code;
  // Meat, cheese and deli labels are printed in the store and hold the price. Leave it out, so the same item matches next time.
  if (inStore(code)) code = code.slice(0, 7) + '000000';
  return code;
}
/** Numbers a store makes up for itself. No public database knows them. */
export const inStore = (code) => code.length === 13 && /^02/.test(code);
