# Cupboard

Scan groceries into a cart at the store, then keep track of what is at home: what it is, where it is and when you bought it. It is a web app you add to your home screen, free and without an account. Your list stays on your phone, and it opens without a signal.

## Use it

- **Cart:** tap Scan and point the camera at a barcode. Scan more, or use + for several of the same. "Add without scanning" is for loose fruit and anything without a barcode.
- **Done shopping:** puts everything in the cart into the cupboard with a date, today's unless you change it. New things ask where they go.
- **Cupboard:** things are grouped by place, oldest first, with their dates. Tap Take out in the list, or scan with the orange button. The oldest one goes first, and Undo puts it back.
- **Places:** Fridge, Freezer, Cabinet and Garage to start with. Add, rename, reorder or remove them under Edit places.
- **Usual place:** the first place you choose for something is used every time you buy it again. When you pick another place, "Put it here next time too" decides whether that changes. Tap an item to change its usual place, name or dates, or to move some of them.

## Good to know

- Product names come from [Open Food Facts](https://world.openfoodfacts.org). Only the barcode number is sent. If it doesn't know a product, type a name once and the app remembers it. Without a signal, names are filled in later.
- Meat, cheese and deli labels printed in the store hold the price. The app ignores that part, so the same item matches next time.
- Everything is kept only on the phone. Settings can send your list to another phone or save it as a file.
- iPhone: install it before you start scanning, because the installed app keeps its own list, separate from Safari's.

## Move to a new phone, or share a cupboard

Settings > Send my list (or Save as a file), then Settings > Open a list on the other phone. It asks what to do:

- **Replace** erases that phone's list and uses the file, cart included. Use it for a new phone, or to go back to a backup.
- **Merge** combines the two for people who share a cupboard. What either of you added is kept, and what either of you took out is removed. Carts are not shared. If you both scanned the same groceries, it asks whether to count them once. Send the merged list back and merge it there, and both phones match.

Both can be undone right away. Both phones need version 2 or newer. Taking the same last item out on both phones counts as two if there were more of them.

## Install it on a phone

Add `#install` to the link to open the install steps. On Android use Chrome, on iPhone use Safari.

## Work on it

`npm start`, then open http://localhost:8080/cupboard/. `npm test` runs the tests. Phones only allow the camera on `https://` pages.

Every push to `main` publishes the `app` folder to GitHub Pages (one-time setup: Settings > Pages > Source: GitHub Actions). After editing any app file, raise the version number in both `sw.js` (`VERSION`) and `app.js` (`APP`), so installed copies update. A test checks that they match.

`model.js` holds the data and its rules, `merge.js` combines the lists of two phones, `db.js` saves it, `scanner.js` and `scan-worker.js` read barcodes, `codes.js` makes sense of the numbers, `lookup.js` asks for names, and `app.js` draws the screens.

## Credits

[zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT) with [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) (Apache 2.0) reads the barcodes. Product data: Open Food Facts, [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Typeface: [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next), SIL OFL 1.1. Full texts are in [app/licenses.txt](app/licenses.txt).
