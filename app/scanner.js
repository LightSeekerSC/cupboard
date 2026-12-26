import { normalize } from './codes.js';
// Decides when a barcode counts as scanned. Split out so it can be tested without a camera.
//  - One look is not enough, because a blurry picture can be misread. Looks that agree add up, and a clear one counts for more.
//    The short kinds of barcode need more proof: part of a long one, half out of view, can pass for them.
//  - A package held in view counts once. It has to be gone for a moment before it counts again.
// Time alone decides nothing, because a slow phone may manage just one look a second.
export class Gate {
  constructor(gone = 2000) { this.gone = gone; this.held = null; this.heldAt = 0; this.missed = 0; this.maybe = null; }
  /** @param read { code, lines, short }: lines = how many rows of the picture agreed */
  see(read, now) {
    if (!read) { this.missed++; return null; }
    const { code, lines = 4, short = false } = read;
    if (code === this.held && (now - this.heldAt < this.gone || this.missed < 3)) { this.heldAt = now; this.missed = 0; return null; }
    if (code !== this.maybe?.code || now - this.maybe.at > 5000) this.maybe = { code, looks: 0, proof: 0 };
    const m = this.maybe; m.at = now; m.looks++; m.proof += Math.min(lines, 4);
    if (short ? m.looks < 3 || m.proof < 12 : m.looks < 2 || m.proof < 5) return null;
    this.held = code; this.heldAt = now; this.maybe = null; this.missed = 0;
    return code;
  }
}
const isShort = (format) => /^(ean-?_?8|upc-?_?e)$/i.test(format);

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
export class Scanner {
  #stream = null; #run = 0; #worker = null; #native = null; #canvas = document.createElement('canvas');
  paused = false;
  constructor(video, frame, onCode) { this.video = video; this.frame = frame; this.onCode = onCode; }

  async start(camera) {
    this.stop();
    const run = this.#run;
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera here', 'NotFoundError');
    const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    const get = (which) => navigator.mediaDevices.getUserMedia({ audio: false, video: { ...which, ...size } });
    const back = { facingMode: { ideal: 'environment' } };
    const stream = await (camera ? get({ deviceId: { exact: camera } }).catch((e) => { if (e.name === 'NotAllowedError') throw e; return get(back); }) : get(back));
    if (run !== this.#run) { stream.getTracks().forEach((t) => t.stop()); return false; } // closed while the camera was starting
    this.#stream = stream; this.video.srcObject = stream;
    await this.video.play().catch(() => {});
    if (run !== this.#run) return false;
    this.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    this.#loop(run);
    return true;
  }
  stop() { this.#run++; this.#stream?.getTracks().forEach((t) => t.stop()); this.#stream = null; this.video.srcObject = null; }
  get on() { return !!this.#stream; }
  get track() { return this.#stream?.getVideoTracks()[0]; }
  get camera() { return this.track?.getSettings().deviceId; }
  get hasTorch() { return !!this.track?.getCapabilities?.().torch; }
  torch(on) { return this.track?.applyConstraints({ advanced: [{ torch: on }] }); }
  /** Cameras on the back of the phone. Some phones start with one that cannot focus up close. */
  async cameras() {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'), rear = all.filter((d) => /back|rear|environment/i.test(d.label));
    return (rear.length ? rear : all).map((d) => d.deviceId);
  }

  async #loop(run) {
    const gate = new Gate();
    this.#native ??= await this.#phoneReader();
    this.#worker ??= new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' });
    for (let turn = 0; run === this.#run; turn++) {
      const began = performance.now();
      if (!this.paused && this.video.readyState >= 2 && this.#look()) {
        // The phone's own reader is quicker where there is one. The built-in one covers phones without it, and helps out when it finds nothing.
        let found = this.#native ? await this.#native.detect(this.#canvas).then((r) => r.map((b) => ({ text: b.rawValue, format: b.format, x: b.boundingBox.x + b.boundingBox.width / 2, y: b.boundingBox.y + b.boundingBox.height / 2 })), () => { this.#native = false; return []; }) : [];
        if (!found.length && (!this.#native || turn % 2)) found = await this.#read();
        if (run !== this.#run) return;
        const code = this.paused ? null : gate.see(this.#best(found), performance.now());
        if (code) this.onCode(code);
      }
      await new Promise((ok) => setTimeout(ok, Math.max(30, 110 - (performance.now() - began))));
    }
  }
  async #phoneReader() {
    try { return 'BarcodeDetector' in self && (await BarcodeDetector.getSupportedFormats()).includes('ean_13') && new BarcodeDetector({ formats: FORMATS }); } catch { return false; }
  }
  /** Copies the part of the picture around the frame, at full detail. */
  #look() {
    const v = this.video, box = v.getBoundingClientRect(), f = this.frame.getBoundingClientRect(), { videoWidth: vw, videoHeight: vh } = v;
    if (!vw || !box.width) return false;
    const scale = Math.max(box.width / vw, box.height / vh), more = f.height * 0.35; // the picture fills the box, cropped (object-fit: cover)
    const x = (vw - box.width / scale) / 2, y = (vh - box.height / scale) / 2;
    const sx = Math.max(0, x), sw = Math.min(vw - sx, box.width / scale), sy = Math.max(0, y + (f.top - box.top - more) / scale), sh = Math.min(vh - sy, (f.height + 2 * more) / scale);
    const shrink = Math.min(1, 1280 / Math.max(sw, sh)), c = this.#canvas;
    c.width = Math.round(sw * shrink); c.height = Math.round(sh * shrink);
    c.getContext('2d', { willReadFrequently: true }).drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return true;
  }
  #read() {
    const c = this.#canvas, image = c.getContext('2d').getImageData(0, 0, c.width, c.height), w = this.#worker;
    return new Promise((ok) => {
      const done = (found) => { clearTimeout(late); ok(found); };
      const late = setTimeout(() => done([]), 8000); // the first read also loads the reader
      w.onmessage = ({ data }) => { if (data.error) console.warn(data.error); done(data.found); };
      w.onerror = () => done([]);
      w.postMessage(image, [image.data.buffer]);
    });
  }
  /** With several barcodes in view, the one nearest the middle is meant. */
  #best(found) {
    const c = this.#canvas, off = (r) => Math.hypot(r.x - c.width / 2, r.y - c.height / 2);
    for (const r of found.sort((a, b) => off(a) - off(b))) { const code = normalize(r.text, r.format); if (code) return { code, lines: r.lines, short: isShort(r.format) }; }
    return null;
  }
}
