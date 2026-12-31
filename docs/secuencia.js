// Recorre las posiciones: mover, reposar, fotografiar, guardar.
import { espera } from './base.js';

// Las fotos por vuelta dividen 200: el plato para siempre en un paso completo del motor.
export const PROGRAMAS = {
  rapido: { nombre: 'Rápida', fotos: 25, alturas: [65, 40, 15] },
  normal: { nombre: 'Normal', fotos: 40, alturas: [75, 50, 25, 5] },
  detallado: { nombre: 'Detallada', fotos: 50, alturas: [80, 60, 40, 20, 0] },
};
// Derecho, el celular cuelga unos 135 mm bajo el lente: estos ángulos dejan más de 5 mm hasta la mesa.
// Calculados de las láminas v4; corregir con los del CAD.
const MIN_DERECHO = { 100: 13, 120: 11, 140: 10, 160: 9, 180: 8 };
export const anguloMinimo = (lente, pose) => Math.max(lente <= 100 ? 10 : 0, pose === 'derecho' ? MIN_DERECHO[lente] ?? 13 : 0);
export function posiciones(prog, lente, pose = 'derecho') {
  const p = PROGRAMAS[prog], min = anguloMinimo(lente, pose), r = [];
  p.alturas.forEach((h, v) => { for (let i = 0; i < p.fotos; i++) r.push({ plato: (v * p.fotos + i) * 360 / p.fotos, brazo: Math.max(h, min) }); });
  return r;
}
export const nombreFoto = (i, pasada, pos) =>
  `p${pasada}_${String(i + 1).padStart(3, '0')}_b${String(Math.round(pos.brazo)).padStart(2, '0')}_g${(pos.plato % 360).toFixed(1).padStart(5, '0')}.jpg`;

export class Captura {
  pausada = false; parada = false; hechas = 0; repetidas = 0;
  constructor({ base, camara, guardar, lista, pasada, reposo = 700, alAvanzar = () => {}, alPausar = () => {} }) {
    Object.assign(this, { base, camara, guardar, lista, pasada, reposo, alAvanzar, alPausar });
  }
  pausar(motivo = '') { if (!this.parada && !this.pausada) { this.pausada = true; this.alPausar(true, motivo); } }
  seguir() { if (this.pausada) { this.pausada = false; this.alPausar(false, ''); } }
  async parar() { this.parada = true; this.pausada = false; await this.base.parar().catch(() => {}); }

  // Devuelve true si terminó y false si la persona la paró.
  async correr() {
    let brillo = null;
    while (this.hechas < this.lista.length) {
      const pos = this.lista[this.hechas];
      if (!await this.#turno()) return false;
      if (!await this.#mover(pos)) return false;
      await espera(this.reposo);
      if (!await this.#turno()) return false;
      try {
        let f = await this.camara.foto();
        const raro = b => brillo && (b < brillo * .6 || b > brillo * 1.6);
        if (raro(f.datos.brillo)) { f.img.close(); await espera(500); f = await this.camara.foto(); this.repetidas++; }
        brillo = f.datos.brillo;
        f.img.close();
        const nombre = nombreFoto(this.hechas, this.pasada, pos);
        await this.guardar(nombre, f.blob, { archivo: nombre, pasada: this.pasada, plato: +(pos.plato % 360).toFixed(2), brazo: pos.brazo, ...f.datos });
      } catch (e) {  // la posición no avanza: se repite la misma foto al seguir
        this.pausar(e.name === 'QuotaExceededError' ? 'No queda espacio en el celular.' : 'No se pudo tomar o guardar la foto.');
        continue;
      }
      this.hechas++;
      this.alAvanzar(this.hechas, this.lista.length);
    }
    return true;
  }
  async #turno() { while (this.pausada && !this.parada) await espera(150); return !this.parada; }
  async #mover(pos) {
    for (;;) {
      if (!await this.#turno()) return false;
      try { await this.base.mover(pos.plato, pos.brazo); return true; } catch (e) {
        if (this.parada) return false;
        if (e.motivo === 'ocupada') { await espera(800); continue; }
        if (['desconectada', 'escritura', 'sin respuesta'].includes(e.motivo)) {
          if (!await this.#reconectar()) this.pausar('Se perdió la conexión con la base. Acércate, revisa que esté encendida y pulsa Seguir.');
          continue;
        }
        throw e;  // origen perdido, límites o interruptor: hay que empezar otra vez
      }
    }
  }
  async #reconectar() {
    for (const ms of [500, 1500, 4000]) {
      if (this.parada) return false;
      await espera(ms);
      try { if (!this.base.conectada) await this.base.enlazar(); return true; } catch { /* siguiente intento */ }
    }
    return false;
  }
}
