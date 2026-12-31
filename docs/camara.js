// Cámara del celular con enfoque y exposición fijos.
import { espera } from './base.js';
const W = 320, H = 240;
const lienzo = document.createElement('canvas');
lienzo.width = W; lienzo.height = H;
const cx = lienzo.getContext('2d', { willReadFrequently: true });

// Nitidez, brillo y tono de la mitad central de la imagen.
function medir(img, w, h) {
  const k = Math.min(w / W, h / H) / 2;
  cx.drawImage(img, (w - W * k) / 2, (h - H * k) / 2, W * k, H * k, 0, 0, W, H);
  const d = cx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
  let r = 0, b = 0, l = 0, s = 0;
  for (let i = 0; i < g.length; i++) { r += d[i * 4]; b += d[i * 4 + 2]; l += g[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2]; }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, q = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - W] - g[i + W]; s += q * q; }
  return { nitidez: +(s / g.length).toFixed(1), brillo: +(l / g.length).toFixed(1), tono: +(r / (b || 1)).toFixed(3) };
}

export class Camara {
  cap = {}; #fijo = {}; #opciones; #pista; #ic;
  constructor(video) { this.video = video; }
  get lista() { return this.#pista?.readyState === 'live'; }
  get ajustes() { return { ...this.#fijo }; }

  async abrir() {
    const pedir = extra => navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 4096 }, height: { ideal: 3072 }, ...extra } });
    this.cerrar();
    let s = await pedir({ facingMode: { ideal: 'environment' } });
    // En los Samsung la principal es "camera 0"; el filtro del aparato está centrado en ella.
    const principal = (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'videoinput' && /camera\s*0\b.*back/i.test(d.label));
    if (principal && principal.deviceId !== s.getVideoTracks()[0].getSettings().deviceId) {
      s.getTracks().forEach(t => t.stop());
      s = await pedir({ deviceId: { exact: principal.deviceId } });
    }
    this.#pista = s.getVideoTracks()[0];
    this.video.srcObject = s;
    await this.video.play();
    this.cap = this.#pista.getCapabilities?.() ?? {};
    this.#ic = new ImageCapture(this.#pista);
    const f = await this.#ic.getPhotoCapabilities().catch(() => null);
    this.#opciones = {
      ...(f?.imageWidth?.max ? { imageWidth: f.imageWidth.max, imageHeight: f.imageHeight.max } : {}),
      ...(f?.fillLightMode?.includes('off') ? { fillLightMode: 'off' } : {}) };
    this.#fijo = {};
    if (this.cap.whiteBalanceMode?.includes('manual') && this.cap.colorTemperature) Object.assign(this.#fijo, { whiteBalanceMode: 'manual', colorTemperature: 5000 });
    if (this.cap.zoom) this.#fijo.zoom = this.cap.zoom.min;
    await this.#aplicar();
  }
  cerrar() { this.#pista?.stop(); this.#pista = null; }
  get enfocable() { return !!(this.cap.focusMode?.includes('manual') && this.cap.focusDistance); }
  get exponible() { return !!(this.cap.exposureMode?.includes('manual') && this.cap.exposureTime); }
  async #aplicar(o = {}) {
    Object.assign(this.#fijo, o);
    if (Object.keys(this.#fijo).length) await this.#pista.applyConstraints({ advanced: [this.#fijo] }).catch(() => {});
  }
  medir() { return medir(this.video, this.video.videoWidth, this.video.videoHeight); }

  // El enfoque se maneja en dioptrías (1/m): sus pasos cambian la imagen de forma pareja.
  get rangoFoco() { const c = this.cap.focusDistance; return [1 / Math.min(c.max, .5), 1 / c.min]; }
  enfocar(dioptrias) { const c = this.cap.focusDistance; return this.#aplicar({ focusMode: 'manual', focusDistance: Math.min(c.max, Math.max(c.min, 1 / dioptrias)) }); }

  async ajustar() {
    if (this.exponible) await this.#exponer(115);
    let foco = null;
    if (this.enfocable) {
      const [a, b] = this.rangoFoco, probar = async lista => {
        let mejor = [-1, a];
        for (const d of lista) { await this.enfocar(d); await espera(350); const n = this.medir().nitidez; if (n > mejor[0]) mejor = [n, d]; }
        return mejor[1];
      };
      const paso = (b - a) / 12, en = x => Math.min(b, Math.max(a, x));
      const bruto = await probar(Array.from({ length: 13 }, (_, i) => a + i * paso));
      foco = await probar([-.6, -.3, 0, .3, .6].map(k => en(bruto + k * paso)));
      await this.enfocar(foco);
      await espera(350);
    }
    if (this.exponible) await this.#exponer(115);
    return foco;
  }
  async #exponer(meta) {
    const T = this.cap.exposureTime, I = this.cap.iso, lim = (x, r) => Math.min(r.max, Math.max(r.min, x));
    let iso = I ? lim(100, I) : 0, t = lim(this.#fijo.exposureTime ?? 166, T);  // unidades de 0.1 ms
    if (this.#fijo.iso) iso = this.#fijo.iso;
    for (let i = 0; i < 8; i++) {
      await this.#aplicar({ exposureMode: 'manual', exposureTime: t, ...(I ? { iso } : {}) });
      await espera(450);
      const b = this.medir().brillo;
      if (Math.abs(b - meta) < 8) break;
      let f = Math.min(4, Math.max(.25, (meta / Math.max(b, 2)) ** 1.8));
      if (I && t * f > 500) { iso = lim(iso * t * f / 500, I); t = lim(500, T); }  // más de 50 ms: subir ISO
      else if (I && iso > lim(100, I) && f < 1) iso = lim(iso * f, { min: lim(100, I), max: I.max });
      else t = lim(t * f, T);
    }
  }
  async compensar(pasos) {
    if (!this.exponible) return;
    this.#base ??= this.#fijo.exposureTime;
    const T = this.cap.exposureTime;
    await this.#aplicar({ exposureTime: Math.min(T.max, Math.max(T.min, this.#base * 2 ** pasos)) });
  }
  #base;
  olvidarCompensacion() { this.#base = undefined; }

  async foto() {
    let blob;
    try { blob = await this.#ic.takePhoto(this.#opciones); }
    catch { await espera(300); blob = await this.#ic.takePhoto(); }
    const img = await createImageBitmap(blob);
    const datos = { ancho: img.width, alto: img.height, ...medir(img, img.width, img.height) };
    return { blob, img, datos };  // quien la recibe cierra img
  }
}
