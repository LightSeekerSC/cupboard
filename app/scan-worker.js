// Reads barcodes away from the main thread, so buttons stay quick.
import { prepareZXingModule, readBarcodes } from './vendor/zxing/reader/index.js';
prepareZXingModule({ overrides: { locateFile: () => new URL('./vendor/zxing/reader/zxing_reader.wasm', import.meta.url).href } });
const options = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, tryRotate: true, tryInvert: false, tryDownscale: true, maxNumberOfSymbols: 3, minLineCount: 1 }; // weak reads are weighed in scanner.js
onmessage = async ({ data: image }) => {
  try {
    const found = await readBarcodes(image, options);
    postMessage({ found: found.filter((r) => r.isValid).map((r) => ({ text: r.text, format: r.format, lines: r.lineCount, x: (r.position.topLeft.x + r.position.bottomRight.x) / 2, y: (r.position.topLeft.y + r.position.bottomRight.y) / 2 })) });
  } catch (e) { postMessage({ found: [], error: String(e) }); }
};
