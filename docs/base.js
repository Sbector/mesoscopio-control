// Comunicación con la base. Protocolo: firmware_base/protocolo.h
const SERVICIO = '6d65736f-0001-4d65-8000-5c6f70696f01';
const ORDEN = '6d65736f-0002-4d65-8000-5c6f70696f01';
const AVISO = '6d65736f-0003-4d65-8000-5c6f70696f01';
export const espera = ms => new Promise(r => setTimeout(r, ms));

export class FallaBase extends Error {
  constructor(motivo) { super(motivo); this.motivo = motivo; }
}

export class Base {
  alAviso = () => {};   // 'BOTON', 'ESTADO x' o 'DESCONECTADA'
  #n = 0; #pendientes = new Map(); #orden; #aviso; #disp;

  async conectar() {
    this.#disp = await navigator.bluetooth.requestDevice({
      filters: [{ services: [SERVICIO] }, { namePrefix: 'Mesoscopio' }], optionalServices: [SERVICIO] });
    this.#disp.addEventListener('gattserverdisconnected', () => {
      for (const p of this.#pendientes.values()) p.no(new FallaBase('desconectada'));
      this.#pendientes.clear();
      this.alAviso('DESCONECTADA');
    });
    await this.enlazar();
  }
  alFase = () => {};
  get conectada() { return !!this.#disp?.gatt.connected; }
  // Chrome puede quedarse esperando sin fin: cada fase tiene límite y se intenta dos veces.
  async enlazar() {
    for (let intento = 1; ; intento++) {
      try { await this.#enlazar(); return; } catch (e) {
        this.#disp.gatt.disconnect();
        if (intento === 2) throw e;
        await espera(800);
      }
    }
  }
  async #fase(nombre, ms, promesa) {
    this.alFase(nombre);
    let t;
    const fin = new Promise((_, no) => { t = setTimeout(() => no(new Error('sin respuesta')), ms); });
    try { return await Promise.race([promesa, fin]); }
    catch (e) { throw e instanceof FallaBase ? e : Object.assign(new FallaBase('enlace'), { fase: nombre, detalle: `${e.name}: ${e.message}` }); }
    finally { clearTimeout(t); }
  }
  async #enlazar() {
    const gatt = await this.#fase('Abriendo la conexión', 20000, this.#disp.gatt.connect());
    const s = await this.#fase('Buscando el servicio de la base', 12000, gatt.getPrimaryService(SERVICIO));
    this.#orden = await this.#fase('Preparando las órdenes', 8000, s.getCharacteristic(ORDEN));
    this.#aviso?.removeEventListener('characteristicvaluechanged', this.#leer);
    this.#aviso = await this.#fase('Preparando los avisos', 8000, s.getCharacteristic(AVISO));
    this.#aviso.addEventListener('characteristicvaluechanged', this.#leer);
    this.#n = 0;  // la base reinicia la cuenta en cada conexión
    await this.#fase('Activando los avisos', 8000, this.#aviso.startNotifications());
    this.alFase('Saludando a la base');
    await this.enviar('HOLA');
  }
  #leer = e => {
    const t = new TextDecoder().decode(e.target.value), [n, tipo, ...r] = t.split(' ');
    if (n === '0') { this.alAviso([tipo, ...r].join(' ')); return; }
    const p = this.#pendientes.get(+n);
    if (!p) return;
    this.#pendientes.delete(+n);
    if (tipo === 'ERROR') p.no(new FallaBase(r[0])); else p.si(r.map(Number));
  };
  async enviar(texto, limite = 8000) {
    if (!this.conectada) throw new FallaBase('desconectada');
    const n = ++this.#n;
    const res = new Promise((si, no) => this.#pendientes.set(n, { si, no }));
    res.catch(() => {});
    try {
      await this.#orden.writeValueWithResponse(new TextEncoder().encode(`${n} ${texto}`));
    } catch { this.#pendientes.delete(n); throw new FallaBase(this.conectada ? 'escritura' : 'desconectada'); }
    let t;
    const fin = new Promise((_, no) => { t = setTimeout(() => { this.#pendientes.delete(n); no(new FallaBase('sin respuesta')); }, limite); });
    try { return await Promise.race([res, fin]); } finally { clearTimeout(t); }
  }
  origen() { return this.enviar('ORIGEN', 90000); }
  mover(plato, brazo) { return this.enviar(`MOVER ${plato.toFixed(2)} ${brazo.toFixed(2)}`, 60000); }
  lente(mm) { return this.enviar(`LENTE ${mm}`); }
  parar() { return this.enviar('PARAR'); }
}

// Base simulada, para probar la webapp sin el aparato.
export class BaseDemo {
  alAviso = () => {}; alFase = () => {}; conectada = false; origenListo = false; mm = 140; pos = [0, 90];
  async conectar() { await this.enlazar(); }
  async enlazar() { await espera(200); this.conectada = true; }
  async #ver() { if (!this.conectada) throw new FallaBase('desconectada'); }
  async origen() { await this.#ver(); await espera(600); this.origenListo = true; this.pos = [0, 89]; return this.pos; }
  async mover(p, b) {
    await this.#ver();
    if (!this.origenListo) throw new FallaBase('origen');
    if (b < (this.mm <= 100 ? 10 : 0) || b > 90) throw new FallaBase('limites');
    await espera(80); await this.#ver();
    this.pos = [p, b];
    return this.pos;
  }
  async lente(mm) { this.mm = mm; }
  async parar() { this.origenListo = false; }
}
