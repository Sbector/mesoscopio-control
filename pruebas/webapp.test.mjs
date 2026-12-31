// node --test pruebas/
import test from 'node:test';
import assert from 'node:assert/strict';
import { Base, FallaBase } from '../docs/base.js';
import { Captura, PROGRAMAS, anguloMinimo, posiciones, nombreFoto } from '../docs/secuencia.js';

const foto = { img: { close() {} }, blob: {}, datos: { brillo: 100 } };
const armar = (mover, extra = {}) => {
  const hechas = [], pausas = [];
  const base = { conectada: true, mover, enlazar: async () => { base.conectada = true; }, parar: async () => {}, ...extra.base };
  const c = new Captura({ base, camara: { foto: async () => foto, ...extra.camara }, guardar: extra.guardar ?? (async n => hechas.push(n)),
    lista: posiciones('rapido', 140).slice(0, 5), pasada: 1, reposo: 0, alPausar: (p, m) => { pausas.push(m); if (p && extra.seguir) setTimeout(() => c.seguir(), 10); } });
  return { c, base, hechas, pausas };
};

test('cada programa para en pasos completos y respeta el límite a 100 mm', () => {
  for (const k in PROGRAMAS) {
    assert.equal(200 % PROGRAMAS[k].fotos, 0);
    const l = posiciones(k, 100);
    assert.equal(l.length, PROGRAMAS[k].fotos * PROGRAMAS[k].alturas.length);
    assert.ok(l.every(p => p.brazo >= 10 && p.plato < 3600));
    assert.equal(new Set(l.map((p, i) => nombreFoto(i, 1, p))).size, l.length);
  }
});
test('con el celular derecho nunca llega a la mesa', () => {
  const rad = Math.PI / 180;
  for (const lente of [100, 120, 140, 160, 180]) {
    const altura = g => 116 + lente * Math.sin(g * rad) - 134.9 * Math.cos(g * rad);
    assert.ok(altura(anguloMinimo(lente, 'derecho')) >= 5, String(lente));
    for (const k in PROGRAMAS) {
      const l = posiciones(k, lente, 'derecho');
      assert.ok(l.every(p => altura(p.brazo) >= 5));
      assert.equal(new Set(l.map((p, i) => nombreFoto(i, 1, p))).size, l.length);
    }
  }
  assert.equal(anguloMinimo(100, 'cabeza'), 10);
  assert.equal(anguloMinimo(140, 'cabeza'), 0);
  assert.equal(anguloMinimo(140, 'horizontal'), 0);
});
test('reconecta y repite la misma posición', async () => {
  let n = 0;
  const { c, base, hechas } = armar(async () => { if (++n === 3) { base.conectada = false; throw new FallaBase('desconectada'); } });
  assert.equal(await c.correr(), true);
  assert.equal(hechas.length, 5);
  assert.equal(n, 6);
});
test('si no se puede guardar, pausa y repite esa foto', async () => {
  let n = 0; const ok = [];
  const { c, pausas } = armar(async () => {}, { seguir: true, guardar: async x => { if (++n === 2) throw new Error('x'); ok.push(x); } });
  assert.equal(await c.correr(), true);
  assert.equal(ok.length, 5);
  assert.match(pausas[0], /guardar/);
});
test('se detiene si la base perdió el origen', async () => {
  const { c } = armar(async () => { throw new FallaBase('origen'); });
  await assert.rejects(c.correr(), { motivo: 'origen' });
});
test('repite una foto con la luz muy distinta', async () => {
  let n = 0;
  const { c, hechas } = armar(async () => {}, { camara: { foto: async () => ({ ...foto, datos: { brillo: ++n === 3 ? 10 : 100 } }) } });
  await c.correr();
  assert.equal(hechas.length, 5); assert.equal(n, 6); assert.equal(c.repetidas, 1);
});
test('la conexión Bluetooth numera, responde, avisa y falla bien', async () => {
  let cuelga = 1;  // el primer intento falla
  const enviadas = [], aviso = new EventTarget(), disp = new EventTarget();
  const decir = t => { aviso.value = new TextEncoder().encode(t); aviso.dispatchEvent(new Event('characteristicvaluechanged')); };
  aviso.startNotifications = async () => {};
  const orden = { writeValueWithResponse: async b => { const t = new TextDecoder().decode(b); enviadas.push(t); const n = t.split(' ')[0];
    setTimeout(() => { if (/MOVER 14.40 75.00/.test(t)) decir(`${n} LISTO 14.40 75.00`); else if (/HOLA|PARAR/.test(t)) decir(`${n} LISTO 0 0`); else if (/LENTE/.test(t)) decir(`${n} ERROR limites`); }, 1); } };
  disp.gatt = { connected: false, disconnect: () => { disp.gatt.connected = false; }, connect: async () => { if (cuelga-- > 0) throw new Error('GATT'); disp.gatt.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async u => u.includes('-0002-4d65') || u.startsWith('6d65736f-0002') ? orden : aviso }) }; } };
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => disp } }, configurable: true });
  const b = new Base(), avisos = []; b.alAviso = t => avisos.push(t);
  await b.conectar();
  assert.deepEqual(await b.mover(14.4, 75), [14.4, 75]);
  await assert.rejects(b.lente(130), { motivo: 'limites' });
  decir('0 ESTADO lista'); decir('0 BOTON');
  assert.deepEqual(avisos, ['ESTADO lista', 'BOTON']);
  const cola = b.origen();
  disp.gatt.connected = false; disp.dispatchEvent(new Event('gattserverdisconnected'));
  await assert.rejects(cola, { motivo: 'desconectada' });
  await b.enlazar(); await b.enlazar();
  decir('0 BOTON');
  assert.equal(avisos.filter(a => a === 'BOTON').length, 2);  // sin escuchas duplicadas
  assert.equal(enviadas.at(-1), '1 HOLA');
  cuelga = 9;
  await assert.rejects(b.enlazar(), { motivo: 'enlace', fase: 'Abriendo la conexión' });
});

test('si los avisos se atoran, sigue leyendo', { timeout: 20000 }, async () => {
  const cola = [], disp = new EventTarget(), aviso = new EventTarget();
  let ocupado = 0;
  const una = async f => { assert.equal(ocupado++, 0, 'dos operaciones a la vez'); await new Promise(r => setTimeout(r, 2)); ocupado--; return f(); };
  aviso.properties = { read: true };
  aviso.startNotifications = () => new Promise(() => {});  // nunca responde
  aviso.readValue = () => una(() => new DataView(new TextEncoder().encode(cola.shift() ?? '').buffer));
  const orden = { writeValueWithResponse: b => una(() => { const [n, o] = new TextDecoder().decode(b).split(' '); cola.push(`0 ESTADO lista`, o === 'MOVER' ? `${n} LISTO 9.00 40.00` : `${n} HOLA 1 140`); }) };
  disp.gatt = { connected: false, disconnect() { this.connected = false; }, async connect() { this.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async u => u.startsWith('6d65736f-0002') ? orden : aviso }) }; } };
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => disp } }, configurable: true });
  const b = new Base();
  await b.conectar();
  assert.deepEqual(await b.mover(9, 40), [9, 40]);
  disp.gatt.connected = false;
});
