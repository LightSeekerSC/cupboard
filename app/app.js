import { Model, day, daysBetween } from './model.js';
import { readBackup, combine } from './merge.js';
import { readAll, write, replaceAll } from './db.js';
import { normalize, inStore } from './codes.js';
import { lookup } from './lookup.js';
import { Scanner } from './scanner.js';

const APP = 2; // must match VERSION in sw.js; bump both on every change
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const { data, aria, ...rest } = props, e = Object.assign(document.createElement(tag), rest); Object.assign(e.dataset, data); for (const k in aria) e.setAttribute(`aria-${k}`, aria[k]); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
// All GitHub Pages apps of one person share this storage, so every key carries the app's name.
const saved = { get: (k) => { try { return localStorage.getItem(`cupboard.${k}`); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(`cupboard.${k}`, v); } catch { /* only a preference */ } } };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- saving ----------
const others = 'BroadcastChannel' in self ? new BroadcastChannel('cupboard') : null;
const model = new Model(async (changes) => { await write(changes); others?.postMessage('changed'); }, saved.get('phone') ?? newPhone());
/** A name for this phone's own counts. It gets a new one whenever its list is replaced, because counts under the old name may not match any more. */
function newPhone() { const id = crypto.randomUUID().slice(0, 8); saved.set('phone', id); return id; }
const failed = (e) => { console.error(e); notice('This change could not be saved. Your phone may be out of space.'); };
/** Makes a change, saves it, and redraws. With words, it also offers to undo it. */
function change(done, words) {
  done.saved?.catch(failed);
  if (words) toast(words, done.undo); else hideToast(); // an older Undo no longer fits what is on screen
  draw();
  return done.value;
}
// The same data can be open in the browser and in the installed app.
others?.addEventListener('message', async () => { model.load(await readAll()); hideToast(); draw(); });

// ---------- words ----------
const title = (p) => p.name || 'Unknown item';
const about = (p) => [p.brand, p.size].filter(Boolean).join(', ');
const noAnswer = new Set(); // products whose name could not be asked for yet
const waiting = (p) => p.lookup === 'wait' && navigator.onLine && !noAnswer.has(p.id);
const state = (p) => waiting(p) ? 'Looking up the name…' : p.lookup === 'wait' ? 'No connection for the name yet. Tap to add one' : 'Tap to add a name';
const date = (s) => new Date(`${s}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(s.slice(0, 4) === day().slice(0, 4) ? {} : { year: 'numeric' }) });
function age(s) { const n = daysBetween(s, day()); return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 0 ? `in ${plural(-n, 'day')}` : n < 60 ? `${n} days ago` : `${Math.floor(n / 30.4)} months ago`; }
const at = (place) => model.placeName(place) ?? 'No place yet';

let noticeTimer, toastTimer, toastUndo;
function notice(text, seconds) { clearTimeout(noticeTimer); $('notice').textContent = text; $('notice').hidden = !text; if (seconds) noticeTimer = setTimeout(() => notice(''), seconds * 1000); }
const topDialog = () => [...document.querySelectorAll('dialog[open]')].sort((a, b) => a.openedAt - b.openedAt).at(-1);
function toast(text, undo) {
  clearTimeout(toastTimer); toastUndo = undo;
  const t = $('toast'); (topDialog() ?? document.body).append(t); // anything outside the open dialog cannot be tapped
  t.firstChild.textContent = text; t.lastChild.hidden = !undo; t.hidden = false;
  toastTimer = setTimeout(hideToast, 7000);
}
function hideToast() { clearTimeout(toastTimer); toastUndo = null; $('toast').hidden = true; }
$('toast').lastChild.onclick = () => { const undo = toastUndo; hideToast(); if (undo) change(undo()); };

function show(id) { const d = $(id); if (!d.open) { d.openedAt = performance.now(); d.tabIndex = -1; d.showModal(); d.focus({ preventScroll: true }); } } // focus the dialog itself, so the keyboard stays down
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('close', () => { if (d.contains($('toast'))) (topDialog() ?? document.body).append($('toast')); });
  if (d.id !== 'scanner') d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();

// ---------- pieces ----------
function stepper(n, set, what, { min = 0, max = Infinity } = {}) {
  return el('div', { className: 'qty' },
    el('button', { type: 'button', textContent: '−', disabled: n <= min, onclick: () => set(n - 1), data: { k: `less ${what}` }, aria: { label: `One less ${what}` } }),
    el('output', { textContent: n }),
    el('button', { type: 'button', textContent: '+', disabled: n >= max, onclick: () => set(n + 1), data: { k: `more ${what}` }, aria: { label: `One more ${what}` } }));
}
const placeButton = (place, what, onclick) => el('button', { type: 'button', className: model.placeName(place) ? 'place' : 'place none', textContent: model.placeName(place) ?? 'Choose a place', onclick, data: { k: `place ${what}` }, aria: { label: `${what}: ${at(place)}. Change place` } });
function nameButton(p, ...more) {
  return el('button', { type: 'button', className: p.name ? 'name' : 'name unnamed', onclick: () => openItem(p.id), data: { k: `name ${p.id}` } },
    el('b', { textContent: title(p) }), p.name ? about(p) && el('small', { textContent: about(p) }) : el('small', { textContent: state(p) }), ...more);
}
/** Swaps in new content without losing the keyboard or screen reader's spot. */
function fill(box, ...kids) {
  const k = box.contains(document.activeElement) && document.activeElement.dataset.k;
  box.replaceChildren(...kids);
  if (k) [...box.querySelectorAll('[data-k]')].find((e) => e.dataset.k === k)?.focus({ preventScroll: true });
}

// ---------- the two screens ----------
let view = saved.get('view') === 'cupboard' ? 'cupboard' : 'cart', only; // only = the place being shown, undefined for all
function draw() {
  const cart = view === 'cart', count = model.cartCount();
  document.body.dataset.view = view;
  $('title').textContent = cart ? 'Cart' : 'Cupboard';
  $('cart-view').hidden = !cart; $('cupboard-view').hidden = cart;
  $('tab-cart').toggleAttribute('aria-current', cart); $('tab-cupboard').toggleAttribute('aria-current', !cart);
  $('cart-count').hidden = !count; $('cart-count').textContent = count;
  $('scan').lastChild.textContent = cart ? 'Scan' : 'Take out'; $('scan').setAttribute('aria-label', cart ? 'Scan things into the cart' : 'Scan things to take out');
  $('done-bar').hidden = !cart || !count; $('done').textContent = `Done shopping: put away ${plural(count, 'item')}`;
  if (cart) drawCart(); else drawCupboard();
  if ($('item').open) drawItem();
  if ($('scanner').open) drawResult();
  if ($('places').open) drawPlaces();
}
function drawCart() {
  $('cart-empty').hidden = model.cart.size > 0;
  fill($('cart-list'), ...model.cartLines().map((l) => {
    const p = model.product(l.id);
    return el('li', {}, nameButton(p), stepper(l.qty, (n) => setCart(p, n), title(p)), placeButton(model.cartPlace(l.id), title(p), () => pickForCart(l.id)));
  }));
}
const setCart = (p, n) => change(model.setCart(p.id, n), n ? undefined : `${title(p)} removed from the cart`);
function pickForCart(id) {
  const p = model.product(id);
  pick({ title: `Where does ${title(p)} go?`, now: model.cartPlace(id), remember: !!model.usual(id), then: ({ place, remember }) => change(model.placeCart(id, place, remember)) });
}

function drawCupboard() {
  const query = $('search').value.trim(), places = model.placeList();
  if (only !== undefined && only !== null && !model.placeName(only)) only = undefined;
  const everything = model.shelves(), loose = everything.some((s) => s.place === null);
  if (only === null && !loose) only = undefined;
  const chip = (text, place) => el('button', { type: 'button', textContent: text, onclick: () => { only = place; draw(); }, data: { k: `show ${text}` }, aria: { pressed: only === place } });
  fill($('filter'), chip('All', undefined), loose && chip('No place yet', null) || '', ...places.map((p) => chip(p.name, p.id)));
  const shelves = model.shelves({ query, place: only, sort: $('sort').value }), gone = query ? model.usedUp(query) : [];
  fill($('shelves'), ...shelves.map((s) => el('section', { className: 'shelf' },
    el('h2', {}, el('span', { textContent: at(s.place) }), el('span', { textContent: plural(s.rows.reduce((n, r) => n + r.qty, 0), 'item') })),
    el('ul', { className: 'list' }, ...s.rows.map((r) => el('li', {},
      nameButton(r.product, ...r.lots.map((l) => el('span', { className: 'dates', textContent: `${r.lots.length > 1 ? `${l.qty} from ` : ''}${date(l.date)}, ${age(l.date)}` }))),
      el('div', { className: 'count' }, r.qty > 1 && el('span', { textContent: `×${r.qty}` }), el('button', { type: 'button', textContent: 'Take out', onclick: () => takeOut(r.product, s.place), data: { k: `take ${r.product.id} ${s.place}` }, aria: { label: `Take out one ${title(r.product)}` } })))))),
  ), gone.length ? el('section', { className: 'shelf' }, el('h2', {}, el('span', { textContent: 'Not in the cupboard now' })),
    el('ul', { className: 'list' }, ...gone.map((p) => el('li', {}, nameButton(p), el('button', { type: 'button', className: 'wide', textContent: 'Add to cart', onclick: () => change(model.addToCart(p.id), `${title(p)} added to the cart`) }))))) : '');
  const empty = !shelves.length && !gone.length, [h, p] = $('cupboard-empty').children;
  $('cupboard-empty').hidden = !empty;
  if (!empty) return;
  h.textContent = !model.inStock().length ? 'Nothing in the cupboard yet' : query ? 'Nothing matches' : `Nothing in ${at(only)}`;
  p.textContent = !model.inStock().length ? 'Scan things into your cart, then tap Done shopping to put them here.' : query ? 'Check the spelling, or search for fewer letters.' : 'Things you put here will show up with the date you bought them.';
}
function takeOut(p, place) {
  const act = model.takeOut(p.id, place), lot = act.value;
  if (lot) change(act, `Took out ${title(p)} from ${date(lot.date)}`);
}
function go(to) { if (view !== to) { view = to; saved.set('view', to); hideToast(); } draw(); }
$('tab-cart').onclick = () => go('cart'); $('tab-cupboard').onclick = () => go('cupboard');
$('search').oninput = draw;
$('sort').value = saved.get('sort') === 'name' ? 'name' : 'oldest';
$('sort').onchange = () => { saved.set('sort', $('sort').value); draw(); };

// ---------- choosing a place ----------
let picking;
/** remember: true shows the "next time too" box, false hides it because the choice is always kept. */
function pick(options) {
  picking = { qty: options.max ?? 1, ...options };
  $('picker-title').textContent = options.title; $('picker-new').value = '';
  $('picker-remember').hidden = !options.remember; $('picker-remember').firstChild.checked = true;
  drawPicker(); show('picker');
}
function drawPicker() {
  $('picker-many').hidden = !(picking.max > 1);
  fill($('picker-qty'), stepper(picking.qty, (n) => { picking.qty = n; drawPicker(); }, 'to move', { min: 1, max: picking.max ?? 1 }));
  $('picker-places').replaceChildren(...model.placeList().map((p) => el('button', { type: 'button', textContent: p.name, onclick: () => picked(p.id), aria: { pressed: p.id === picking.now } })));
}
function picked(place) { const { then, qty } = picking; $('picker').close(); then({ place, qty, remember: $('picker-remember').firstChild.checked }); }
$('picker').firstElementChild.onsubmit = (e) => { e.preventDefault(); const name = $('picker-new').value.trim(); if (name) picked(change(model.addPlace(name))); else $('picker-new').focus(); };

// ---------- one item ----------
let item;
function openItem(id) { item = id; const p = model.product(id); $('item-name').value = p.name; $('item-name').placeholder = p.name ? '' : 'What is it?'; drawItem(); show('item'); $('item').scrollTop = 0; if (!p.name) $('item-name').focus(); }
function drawItem() {
  const p = model.product(item);
  if (!p) return $('item').close();
  if (document.activeElement !== $('item-name')) $('item-name').value = p.name;
  $('item-sub').textContent = [about(p), p.code && `Barcode ${p.code}`, !p.name && waiting(p) && state(p)].filter(Boolean).join('. ');
  $('item-sub').hidden = !$('item-sub').textContent;
  $('item-usual').textContent = model.placeName(p.place) ?? 'Choose a place'; $('item-usual').className = model.usual(item) ? 'place' : 'place none';
  const lots = model.stock(item);
  fill($('item-lots'), el('h3', { textContent: lots.length ? `In the cupboard: ${lots.reduce((n, l) => n + l.qty, 0)}` : 'None in the cupboard' }), ...lots.map((l) => {
    const what = `${title(p)} from ${date(l.date)}`;
    return el('div', { className: 'lot' },
      el('input', { type: 'date', value: l.date, onchange: (e) => { if (e.target.value) change(model.redate(l.id, e.target.value)); else e.target.value = l.date; }, data: { k: `date ${l.id}` }, aria: { label: 'Date bought' } }), el('small', { textContent: age(l.date) }),
      placeButton(model.lotPlace(l), what, () => pick({ title: `Move ${title(p)}`, now: model.lotPlace(l), max: l.qty, remember: !!model.usual(p.id), then: ({ place, qty, remember }) => change(model.moveLot(l.id, qty, place, remember)) })),
      stepper(l.qty, (n) => change(model.setLot(l.id, n), n < l.qty ? `Took out ${what}` : undefined), what));
  }));
  $('item-forget').hidden = lots.length > 0 || model.cart.has(item);
}
$('item-name').onchange = () => { if ($('item-name').value.trim()) change(model.rename(item, $('item-name').value)); else $('item-name').value = model.product(item).name; };
$('item-name').onkeydown = (e) => { if (e.key === 'Enter') $('item-name').blur(); };
$('item-usual').onclick = () => { const id = item; pick({ title: `Usual place for ${title(model.product(id))}`, now: model.usual(id), then: ({ place }) => change(model.setUsual(id, place)) }); };
$('item-buy').onclick = () => { const p = model.product(item); change(model.addToCart(item), `${title(p)} added to the cart`); };
$('item-forget').onclick = () => { const p = model.product(item), act = model.forget(item); $('item').close(); change(act, `${title(p)} forgotten`); };

// ---------- places ----------
function openPlaces() { $('place-new').value = ''; drawPlaces(); show('places'); }
function drawPlaces() {
  const list = model.placeList();
  fill($('place-list'), ...list.map((p, i) => el('li', {},
    el('input', { value: p.name, maxLength: 30, autocomplete: 'off', onchange: (e) => { if (!change(model.renamePlace(p.id, e.target.value))) { drawPlaces(); toast(e.target.value.trim() ? 'You already have a place with that name' : 'A place needs a name'); } }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }, data: { k: `name ${p.id}` }, aria: { label: 'Place name' } }),
    el('button', { type: 'button', className: 'icon', textContent: '↑', disabled: i === 0, onclick: () => change(model.shiftPlace(p.id, -1)), data: { k: `up ${p.id}` }, aria: { label: `Move ${p.name} up` } }),
    el('button', { type: 'button', className: 'icon', textContent: '↓', disabled: i === list.length - 1, onclick: () => change(model.shiftPlace(p.id, 1)), data: { k: `down ${p.id}` }, aria: { label: `Move ${p.name} down` } }),
    el('button', { type: 'button', className: 'icon danger', textContent: '✕', onclick: () => change(model.removePlace(p.id), `${p.name} removed`), aria: { label: `Remove ${p.name}` } }))));
}
$('places').firstElementChild.onsubmit = (e) => { e.preventDefault(); const name = $('place-new').value.trim(); if (name) change(model.addPlace(name)); $('place-new').value = ''; $('place-new').focus(); };
$('open-places').onclick = $('edit-places').onclick = openPlaces;

// ---------- done shopping ----------
$('done').onclick = () => {
  $('finish-title').textContent = `Put away ${plural(model.cartCount(), 'item')}`; $('finish-date').value = day();
  const loose = model.cartLines().filter((l) => !model.cartPlace(l.id)).reverse();
  $('finish-places').replaceChildren(...(loose.length ? [el('h3', { textContent: 'Where do these go?' }), el('p', { className: 'fine', textContent: 'You only choose once. Next time they go to the same place.' })] : []), ...loose.map((l) => {
    const name = title(model.product(l.id));
    return el('label', { className: 'assign' }, el('span', { textContent: name }), el('select', { data: { id: l.id }, aria: { label: `Place for ${name}` } }, new Option('No place yet', ''), ...model.placeList().map((p) => new Option(p.name, p.id))));
  }));
  show('finish');
};
$('finish').firstElementChild.onsubmit = () => {
  const act = model.act(() => {
    for (const s of $('finish-places').querySelectorAll('select')) if (s.value) model.placeCart(s.dataset.id, s.value);
    return model.putAway($('finish-date').value).value;
  });
  view = 'cupboard'; saved.set('view', view); only = undefined; $('search').value = ''; $('finish').close();
  change(act, `${plural(act.value, 'item')} put away`);
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear this when space runs low
};

// ---------- typing instead of scanning ----------
function openTyped(mode) {
  const add = mode === 'add';
  $('typed').dataset.mode = mode;
  $('typed-title').textContent = add ? 'Add without scanning' : 'Take out without scanning'; $('typed-label').textContent = 'Name, or the number under the barcode'; $('typed-ok').textContent = add ? 'Add to cart' : 'Take out';
  $('known').replaceChildren(...[...new Set(model.known().filter((p) => p.name && (add || model.stock(p.id).length)).map((p) => p.name))].sort().map((n) => new Option(n)));
  $('typed-text').value = ''; $('typed-error').hidden = true; show('typed'); $('typed-text').focus();
}
$('typed').firstElementChild.onsubmit = (e) => {
  e.preventDefault();
  const text = $('typed-text').value.trim(), mode = $('typed').dataset.mode, wrong = (t) => { $('typed-error').textContent = t; $('typed-error').hidden = false; };
  if (!text) return $('typed-text').focus();
  let id;
  if (/^[\d\s-]{6,}$/.test(text)) {
    const code = normalize(text);
    if (!code) return wrong('That number doesn’t look right. Check every digit, including the small ones at the ends.');
    if (mode === 'add') id = product(code).id; else id = code;
  } else if (mode === 'add') id = model.named(text).id;
  else {
    const hits = model.known().filter((p) => model.stock(p.id).length && model.matches(p, text)), exact = hits.filter((p) => p.name.toLowerCase() === text.toLowerCase());
    if ((exact.length || hits.length) > 1 && exact.length !== 1) return wrong('More than one thing matches. Type more of the name.');
    id = (exact[0] ?? hits[0])?.id;
  }
  if (mode === 'take' && !model.stock(id).length) return wrong('That isn’t in your cupboard.');
  $('typed').close();
  if ($('scanner').open) return handle(id, mode);
  change(model.addToCart(id), `${title(model.product(id))} added to the cart`);
};
$('add-typed').onclick = () => openTyped('add'); $('scan-typed').onclick = () => openTyped($('scanner').dataset.mode);

// ---------- scanner ----------
let result = null; // what the last scan did: { id, mode, lot, undo, code }
const scanner = new Scanner($('video'), $('frame'), (code) => {
  const mode = $('scanner').dataset.mode;
  handle(mode === 'add' ? product(code).id : code, mode);
});
/** The product for a barcode, asking the database about new ones. */
function product(code) { const isNew = !model.product(code), p = model.scanned(code, inStore(code) ? 'none' : 'wait'); if (isNew) lookUpNames(); return p; }
function handle(id, mode) {
  keepName();
  if (mode === 'add') { result = { id, mode }; change(model.addToCart(id)); signal(true); }
  else {
    const act = model.takeOut(id); result = { id, mode, lot: act.value, undo: act.value && act.undo };
    change(act); signal(!!act.value);
  }
}
function keepName() { const i = $('result').querySelector('input'); if (i?.value.trim() && model.product(i.dataset.id)) model.rename(i.dataset.id, i.value).saved.catch(failed); }
function drawResult() {
  const box = $('result'), take = $('scanner').dataset.mode === 'take', typing = box.querySelector('input');
  if (typing && typing === document.activeElement && typing.dataset.id === result?.id && !model.product(result.id).name) return; // don't take the keyboard away
  if (!result) return fill(box, el('p', { textContent: take ? 'Scan something you’ve used up. The oldest one is taken out.' : 'Point the camera at a barcode. Hold it steady inside the frame.' }));
  const p = model.product(result.id), said = (text) => el('span', { className: 'said', textContent: text });
  if (!p || (result.mode === 'take' && !result.lot && !result.back)) return fill(box, el('div', { className: 'top' }, el('b', { textContent: p ? title(p) : `Barcode ${result.id}` })), el('p', { textContent: 'This isn’t in your cupboard, so nothing was taken out.' }));
  const naming = !p.name && !waiting(p) && el('input', { placeholder: p.lookup === 'wait' ? 'No connection yet. Type a name?' : 'No name found. What is it?', data: { id: p.id, k: 'name' }, aria: { label: 'Name of this item' }, autocomplete: 'off', autocapitalize: 'words', maxLength: 80, enterKeyHint: 'done', onchange: (e) => { if (e.target.value.trim()) change(model.rename(p.id, e.target.value)); }, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
  const words = el('div', {}, el('b', { textContent: title(p) }), el('small', { textContent: p.name ? about(p) : waiting(p) ? state(p) : `Barcode ${p.code}` }));
  if (result.mode === 'add') {
    const l = model.cart.get(p.id);
    if (!l) return fill(box, said('Removed from the cart'), el('div', { className: 'top' }, words));
    return fill(box, said('In your cart'), el('div', { className: 'top' }, words, stepper(l.qty, (n) => change(model.setCart(p.id, n)), title(p))), naming || '',
      el('div', { className: 'field' }, el('span', { textContent: 'Goes to' }), placeButton(model.cartPlace(p.id), title(p), () => pickForCart(p.id))));
  }
  const left = model.stock(p.id), n = left.reduce((k, l) => k + l.qty, 0);
  fill(box, said(result.back ? 'Put back' : 'Taken out'), el('div', { className: 'top' }, words, !result.back && el('button', { type: 'button', className: 'wide', textContent: 'Undo', onclick: () => { const { undo } = result; result = { ...result, back: true, undo: null }; change(undo()); } })),
    el('div', { className: 'field' }, el('span', { textContent: `${result.back ? '' : `The one from ${date(result.lot.date)}, ${at(result.lot.place)}. `}${n ? `${n} left` : 'None left'}` }), el('button', { type: 'button', className: 'wide', textContent: n > 0 ? 'See dates' : 'Buy again', onclick: () => { if (n > 0) openItem(p.id); else { result = { id: p.id, mode: 'add' }; change(model.addToCart(p.id)); } } })));
}
function setMode(mode) { keepName(); $('scanner').dataset.mode = mode; for (const b of $('mode').children) b.setAttribute('aria-pressed', b.dataset.mode === mode); result = null; hideToast(); drawResult(); }
for (const b of $('mode').children) b.onclick = () => setMode(b.dataset.mode);

let audio, lock;
function signal(good) {
  navigator.vibrate?.(good ? 60 : [60, 60, 60]);
  $('frame').classList.add('hit'); setTimeout(() => $('frame').classList.remove('hit'), 250);
  if (!$('beep').checked || !audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.frequency.value = good ? 1000 : 260; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + (good ? 0.12 : 0.35));
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.4);
}
$('scan').onclick = () => {
  try { audio ??= new AudioContext(); audio.resume(); } catch { /* no sound, then */ }
  hideToast(); show('scanner'); setMode(view === 'cart' ? 'add' : 'take'); startCamera();
};
async function startCamera(camera = saved.get('camera')) {
  $('scan-problem').hidden = true; $('frame').hidden = false; $('torch').hidden = $('lens').hidden = true; $('torch').setAttribute('aria-pressed', false);
  try {
    if (!await scanner.start(camera)) return;
    $('torch').hidden = !scanner.hasTorch; $('lens').hidden = (await scanner.cameras()).length < 2;
    navigator.wakeLock?.request('screen').then((l) => { lock?.release(); lock = l; if (!$('scanner').open) l.release(); }).catch(() => {});
  } catch (e) {
    console.warn(e);
    $('frame').hidden = true; $('scan-problem').hidden = false;
    $('scan-problem').textContent = e.name === 'NotAllowedError' ? 'Cupboard isn’t allowed to use the camera. Allow it in your browser’s site settings for this page, then open the scanner again. Until then, tap “No barcode?” to type.'
      : e.name === 'NotReadableError' ? 'The camera is busy. Close other apps that use it, then open the scanner again.' : 'No camera was found. Tap “No barcode?” to type a name or number instead.';
  }
}
$('scan-close').onclick = () => $('scanner').close();
$('scanner').addEventListener('close', () => { keepName(); scanner.stop(); lock?.release(); lock = null; result = null; draw(); });
$('torch').onclick = async () => { const on = $('torch').getAttribute('aria-pressed') !== 'true'; try { await scanner.torch(on); $('torch').setAttribute('aria-pressed', on); } catch { $('torch').hidden = true; } };
$('lens').onclick = async () => { const all = await scanner.cameras(), next = all[(all.indexOf(scanner.camera) + 1) % all.length]; saved.set('camera', next); startCamera(next); };
document.addEventListener('visibilitychange', () => { if (!$('scanner').open) return; if (document.hidden) scanner.stop(); else startCamera(); });
// Scanning waits while something covers the camera or a name is being typed.
setInterval(() => { scanner.paused = topDialog() !== $('scanner') || $('result').contains(document.activeElement) && document.activeElement.tagName === 'INPUT'; }, 100);

// ---------- names of products ----------
let looking = false, retry;
async function lookUpNames() {
  if (looking || !navigator.onLine) return;
  looking = true; clearTimeout(retry);
  const tried = new Set(); let misses = 0; // newest first; one that fails must not hold up the rest
  for (let p; misses < 3 && (p = model.known().reverse().find((q) => q.lookup === 'wait' && !tried.has(q.id)));) {
    tried.add(p.id);
    try { const found = await lookup(p.code); noAnswer.delete(p.id); misses = 0; model.described(p.id, found).saved?.catch(failed); }
    catch (e) { console.warn(e); noAnswer.add(p.id); misses++; }
    draw();
  }
  looking = false;
  if (model.known().some((p) => p.lookup === 'wait')) retry = setTimeout(lookUpNames, 30000); // no signal between the shelves, or the database is busy
}
addEventListener('online', () => { lookUpNames(); draw(); }); addEventListener('offline', draw);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lookUpNames(); draw(); } }); // ages change overnight

// ---------- settings ----------
const sizes = [80, 90, 100, 110, 120, 135, 150];
function textSize(step = 0) {
  let i = sizes.indexOf(+saved.get('textSize')); if (i < 0) i = 2;
  i = Math.max(0, Math.min(sizes.length - 1, i + step)); if (step) saved.set('textSize', sizes[i]);
  document.documentElement.style.setProperty('--ui', sizes[i] / 100);
  const [less, out, more] = $('text-size').lastElementChild.children; out.textContent = `${sizes[i]}%`; less.disabled = i === 0; more.disabled = i === sizes.length - 1;
}
$('text-size').lastElementChild.children[0].onclick = () => textSize(-1); $('text-size').lastElementChild.children[2].onclick = () => textSize(1); textSize();
$('beep').checked = saved.get('beep') !== 'off'; $('beep').onchange = () => saved.set('beep', $('beep').checked ? 'on' : 'off');
$('open-settings').onclick = () => { offerUpdate(); $('send').hidden = !canSend(); show('settings'); };
// ---------- moving and sharing the list ----------
const listFile = (type) => new File([JSON.stringify({ app: 'cupboard', version: 2, saved: new Date().toISOString(), data: model.dump() })], `cupboard-${day()}.${type === 'text/plain' ? 'txt' : 'json'}`, { type });
/** Phones only pass some kinds of file between apps, and plain text is always one of them. */
const canSend = () => { try { return !!navigator.canShare?.({ files: [listFile('text/plain')] }); } catch { return false; } };
async function sendList() { try { await navigator.share({ files: [listFile('text/plain')] }); } catch (e) { if (e.name !== 'AbortError') { console.warn(e); saveList(); } } }
function saveList() {
  const file = listFile('application/json'), url = URL.createObjectURL(file);
  el('a', { href: url, download: file.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Saved to your downloads');
}
$('send').onclick = sendList; $('backup').onclick = saveList;
$('restore').onclick = () => $('restore-file').click();
/** Puts another list in the place of this one, all at once. */
async function swap(to) { await replaceAll(to); model.load(to); model.phone = newPhone(); others?.postMessage('changed'); draw(); lookUpNames(); }
const pieces = (lots) => lots.reduce((n, l) => n + l.qty, 0);
$('restore-file').onchange = async () => {
  const [file] = $('restore-file').files; $('restore-file').value = '';
  if (!file) return;
  let theirs; try { theirs = readBackup(await file.text()); } catch (e) { console.warn(e); return toast('That file isn’t a Cupboard list, or it is damaged'); }
  askHow(theirs);
};
const step = (heading, ...kids) => { $('incoming-title').textContent = heading; $('incoming-body').replaceChildren(...kids.filter(Boolean)); show('incoming'); $('incoming').scrollTop = 0; };
const choice = (name, text, main, onclick) => el('button', { type: 'button', className: main ? 'choice main' : 'choice wide', onclick }, el('b', { textContent: name }), el('span', { textContent: text }));
const closing = (text) => el('button', { type: 'button', className: 'plain', textContent: text, onclick: () => $('incoming').close() });
function askHow({ data, saved: when }) {
  const mine = pieces(model.inStock()), count = pieces(data.lots), cart = pieces(data.cart), fresh = !mine && !model.cart.size;
  const time = Number.isNaN(Date.parse(when)) ? '' : `, saved ${new Date(when).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
  const merge = choice('Merge the two lists', 'For two people sharing one cupboard. Keeps what either of you added, and removes what either of you took out.', !fresh, () => tryMerge(data));
  const replace = choice('Replace this phone’s list', fresh ? 'For moving to a new phone. This phone’s list is empty, so nothing is lost.' : 'For moving to a new phone, or going back to a backup. Everything on this phone now is erased.', fresh, async () => {
    const before = model.dump();
    try { await swap(data); } catch (e) { $('incoming').close(); return failed(e); }
    finished('List replaced', `This phone now has ${plural(pieces(model.inStock()), 'item')} in the cupboard and ${plural(model.cartCount(), 'item')} in the cart.`, before);
  });
  step('What should happen with this list?', el('p', { textContent: `The file has ${plural(count, 'item')} in the cupboard${cart ? ` and ${cart} in the cart` : ''}${time}. This phone has ${plural(mine, 'item')}.` }), ...(fresh ? [replace, merge] : [merge, replace]), closing('Cancel'));
}
async function tryMerge(theirs, twins) {
  const before = model.dump(), done = combine(before, theirs, twins);
  if (done.twins.length && !twins) {
    const names = done.twins.slice(0, 8).map((t) => el('li', { textContent: `${t.name || 'Unknown item'}, ${date(t.date)}` }));
    if (done.twins.length > 8) names.push(el('li', { textContent: `and ${done.twins.length - 8} more` }));
    return step('Are these the same things?', el('p', { textContent: 'Each phone added these on its own, with the same date:' }), el('ul', { className: 'bullets' }, ...names),
      choice('Yes, count them once', 'You both scanned the same groceries.', true, () => tryMerge(theirs, 'once')), choice('No, add them up', 'You each bought some.', false, () => tryMerge(theirs, 'add')), closing('Cancel'));
  }
  try { await swap(done.data); } catch (e) { $('incoming').close(); return failed(e); }
  const { added, removed } = done, what = [added && `${plural(added, 'item')} added`, removed && `${plural(removed, 'item')} taken out`].filter(Boolean).join(' and ');
  finished('Lists merged', `${what ? `${what} on this phone` : 'This phone already had everything'}. The cart stays as it was, because a cart isn’t shared.`, before, true);
}
function finished(heading, text, before, merged) {
  step(heading, el('p', { textContent: text }), merged && el('p', { textContent: 'To make the other phone match, send this list back and choose Merge there too.' }),
    merged && el('button', { type: 'button', className: 'main', textContent: canSend() ? 'Send this list back' : 'Save this list as a file', onclick: () => canSend() ? sendList() : saveList() }),
    el('button', { type: 'button', className: 'wide', textContent: 'Undo', onclick: async () => { try { await swap(before); $('incoming').close(); toast('This phone’s list is back as it was'); } catch (e) { failed(e); } } }), el('button', { type: 'button', className: merged ? 'plain' : 'main', textContent: 'Done', onclick: () => { $('incoming').close(); $('settings').close(); } }));
}

// ---------- installing ----------
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const phone = iphone || /Android/.test(navigator.userAgent);
let installEvent, installDone = installed;
function offerInstall() { $('install-strip').hidden = installDone || !(phone || installEvent); $('install-now').hidden = !installEvent; $('install-steps').hidden = !!installEvent; }
function installHelp() {
  $('install-steps').replaceChildren(...(iphone ? ['Open this page in Safari, if it isn’t already.', 'Tap the Share button.', 'Scroll down and tap Add to Home Screen, then Add.', 'Open Cupboard from its new icon.']
    : ['Open this page in Chrome, if it isn’t already.', 'Tap the ⋮ menu.', 'Tap Install app, or Add to Home screen and then Install.', 'Open Cupboard from its new icon.']).map((textContent) => el('li', { textContent })));
  $('install-note').textContent = iphone ? 'Install before you start scanning. iPhones keep the installed app’s list separate from Safari’s.' : 'You get an icon that opens full screen and works without a signal.';
  offerInstall(); show('install-help');
}
async function install() {
  if (!installEvent) return installHelp();
  const e = installEvent; installEvent = null; // the browser allows each offer to be used once
  $('install-help').close(); e.prompt(); if ((await e.userChoice).outcome === 'accepted') installDone = true;
  offerInstall();
}
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; offerInstall(); });
addEventListener('appinstalled', () => { installDone = true; $('install-help').close(); offerInstall(); notice('Installed. Open Cupboard from its new icon.', 10); });
$('install-strip').onclick = $('install-now').onclick = install;

// ---------- updates ----------
let registration, checkedAt = Date.now(), updating = false;
function offerUpdate(text) {
  const ready = !!registration?.waiting && !!navigator.serviceWorker.controller;
  $('update-strip').hidden = !ready; $('version').textContent = text ?? `Version ${APP}${ready ? '. An update is ready' : ''}`;
  $('update').textContent = ready ? 'Install update' : 'Check for updates'; $('update').hidden = !registration;
}
function installUpdate() { updating = true; $('update-strip').textContent = 'Updating…'; registration.waiting?.postMessage('update'); }
$('update-strip').onclick = installUpdate;
$('update').onclick = async () => {
  if (registration.waiting) return installUpdate();
  offerUpdate('Checking…'); $('update').disabled = true;
  try {
    checkedAt = Date.now(); await registration.update();
    const next = registration.installing;
    if (next) {
      offerUpdate('Downloading the update…');
      await new Promise((ok) => { const see = () => { if (next.state !== 'installing') ok(); }; next.addEventListener('statechange', see); see(); });
      offerUpdate(next.state === 'redundant' ? 'The download failed. Try again.' : undefined);
    } else offerUpdate(registration.waiting ? undefined : `Version ${APP} is the latest`);
  } catch { offerUpdate('Couldn’t check. Are you online?'); }
  $('update').disabled = false;
};
async function workOffline() {
  if (!('serviceWorker' in navigator)) return;
  try {
    registration = await navigator.serviceWorker.register('sw.js');
    if (!registration) return;
    const follow = (sw) => sw?.addEventListener('statechange', () => offerUpdate());
    follow(registration.installing); registration.addEventListener('updatefound', () => follow(registration.installing));
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - checkedAt > 36e5) { checkedAt = Date.now(); registration.update().catch(() => {}); } });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
    offerUpdate();
  } catch (e) { console.warn(e); }
}

// ---------- start ----------
try {
  model.load(await readAll());
  if (!saved.get('started')) { if (!model.places.size) for (const n of ['Fridge', 'Freezer', 'Cabinet', 'Garage']) model.addPlace(n).saved.catch(failed); saved.set('started', 1); }
  model.prune().saved.catch(failed);
} catch (e) { console.error(e); notice('Your saved list could not be opened. Private browsing windows can’t save anything; use a normal one.'); }
draw(); offerInstall(); workOffline(); lookUpNames();
if (saved.get('version') && +saved.get('version') !== APP) notice(`Updated to version ${APP}.`, 8);
saved.set('version', APP);
if (location.hash === '#install' && !installed) installHelp();
