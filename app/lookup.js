// Asks Open Food Facts, a free public database, what a barcode is. Only the barcode number is sent.
const clean = (s, max = 80) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
export function parse(product) {
  const name = clean(product?.product_name) || clean(product?.product_name_en) || clean(product?.generic_name);
  return name ? { name, brand: clean(String(product.brands ?? '').split(',')[0], 40), size: clean(product.quantity, 30).replace(/ ?[e℮]$/, '') } : null;
}
/** @returns { name, brand, size }, or null if the database does not know it. Throws when it could not be asked. */
export async function lookup(code) {
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}?product_type=all&fields=product_name,product_name_en,generic_name,brands,quantity`, { signal: AbortSignal.timeout(12000), credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Open Food Facts answered ${r.status}`);
  return parse((await r.json()).product);
}
