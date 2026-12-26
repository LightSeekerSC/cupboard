// Draws the app icons: groceries on two shelves. Needs Playwright: node scripts/make-icons.mjs
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const art = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%"><rect width="100" height="100" fill="#3a1548"/><g transform="translate(50 50) scale(${1 - pad}) translate(-50 -50)"><rect x="12" y="46" width="76" height="6" rx="2" fill="#fff"/><rect x="12" y="84" width="76" height="6" rx="2" fill="#fff"/><path d="M20 46V25l7-9h8l7 9v21z" fill="#c9f04b"/><rect x="49" y="26" width="15" height="20" rx="3" fill="#ff9a4d"/><rect x="69" y="18" width="12" height="28" rx="3" fill="#fff"/><rect x="20" y="60" width="26" height="24" rx="3" fill="#fff"/><path d="M25 65v14M29 65v14M32 65v14M37 65v14M41 65v14" stroke="#3a1548" stroke-width="2"/><circle cx="64" cy="73" r="11" fill="#ff9a4d"/></g></svg>`;
const b = await chromium.launch();
for (const [name, size, pad] of [['icon-192', 192, 0], ['icon-512', 512, 0], ['icon-maskable-512', 512, 0.22], ['apple-touch-icon', 180, 0.05]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<body style="margin:0">${art(pad)}`);
  await p.screenshot({ path: new URL(`../app/icons/${name}.png`, import.meta.url).pathname });
}
await b.close();
