import { Base, BaseDemo, espera } from './base.js';
import { Camara } from './camara.js';
import { Captura, PROGRAMAS, anguloMinimo, posiciones } from './secuencia.js';

const $ = id => document.getElementById(id);
const camara = new Camara($('video'));
let base, captura = null, raiz = null, carpeta = null, sesion = null, pasada = 1, foco = null, bloqueo = null;
const lente = () => +document.querySelector('[name=tam]:checked').value;
const pose = () => document.querySelector('[name=pose]:checked').value;
const programa = () => document.querySelector('[name=prog]:checked').value;

const MOTIVOS = {
  desconectada: 'La base se desconectó. Revisa que esté encendida y vuelve a conectar.',
  origen: 'La base perdió su posición, quizá por un corte de corriente. Hay que mover el brazo otra vez.',
  interruptor: 'El interruptor del brazo no respondió como se esperaba. Apaga el aparato y revisa su cable.',
  limites: 'Esa posición no es segura para el brazo. Revisa el tamaño elegido.',
  ocupada: 'La base todavía se está moviendo. Espera un momento y repite.',
  parada: 'El movimiento se detuvo.',
  'sin respuesta': 'La base no responde. Apágala, enciéndela y vuelve a conectar.',
  enlace: 'No se pudo volver a conectar con la base. Revisa que esté encendida.',
  escritura: 'No se pudo enviar la orden a la base. Inténtalo otra vez.',
};
function avisar(t, mal = false) { $('aviso').textContent = t; $('aviso').hidden = !t; $('aviso').className = mal ? 'mal' : ''; }
function ir(n) {
  for (let i = 1; i < 6; i++) $('s' + i).hidden = i !== n;
  $('paso').textContent = `Paso ${n} de 5`;
  $('visor').hidden = !camara.lista || n < 3;
  avisar('');
  $('app').scrollTo(0, 0);
}
// Desactiva el botón mientras trabaja y muestra el error, si lo hay.
const accion = (id, f) => { $(id).onclick = async () => {
  $(id).disabled = true;
  try { await f(); } catch (e) { if (e.name !== 'AbortError') { console.warn(e); avisar(MOTIVOS[e.motivo] ?? e.aviso ?? 'Algo falló: ' + e.message, true); } }
  finally { $(id).disabled = false; }
}; };
const falla = t => Object.assign(new Error(t), { aviso: t });

// 1. Conectar
async function conectar(nueva) {
  avisar('Elige «Mesoscopio Web» en la lista de Chrome.');
  nueva.alFase = t => { if (!captura) avisar(t + '…'); };
  await nueva.conectar();
  base = nueva;
  base.alAviso = t => {
    if (t === 'BOTON' && captura) { if (captura.pausada) captura.seguir(); else captura.pausar(); }
    if (t === 'ESTADO sin_origen' && captura && !captura.parada) pararCaptura();  // botón largo de la base
    if (t === 'DESCONECTADA' && !captura) avisar(MOTIVOS.desconectada, true);
  };
  avisar('');
  $('s1a').hidden = true; $('s1b').hidden = false;
}
accion('conectar', async () => {
  if (!navigator.bluetooth) throw falla('Este navegador no puede usar Bluetooth. Abre la página en Chrome, en un celular Android.');
  try { await conectar(new Base()); } catch (e) {
    if (e.name === 'NotFoundError') { avisar('No se eligió ningún aparato. Si no aparecía en la lista, revisa que la base esté encendida.'); return; }
    if (e.motivo === 'enlace') throw falla(`No se pudo conectar. Se detuvo en: ${e.fase} (${e.detalle}). Apaga y enciende la base e inténtalo otra vez.`);
    throw e.motivo ? e : falla(`No se pudo conectar (${e.name}: ${e.message}).`);
  }
});
accion('demo', () => conectar(new BaseDemo()));

// Todo lo que pide Chrome con ventanas propias va aquí: esas ventanas no se pueden girar.
let permitida = false;
const seguirListo = () => { $('listo').disabled = !(permitida && raiz); };
accion('permiso', async () => {
  await abrirCamara();
  camara.cerrar();
  permitida = true;
  $('permiso').textContent = 'Cámara permitida';
  seguirListo();
});
accion('listo', async () => ir(2));

// Girar la pantalla: Chrome no gira solo cuando el celular está de cabeza.
const girada = () => document.documentElement.classList.contains('girada');
function girar(si) { document.documentElement.classList.toggle('girada', si); $('girar').setAttribute('aria-pressed', si); }
$('girar').onclick = () => girar(!girada());

// Al inclinarse el brazo el celular podría girar la pantalla, y con ella las fotos.
async function fijarPantalla() {
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock(screen.orientation.type); } catch { /* sigue sin fijarla */ }
}
function soltarPantalla() { try { screen.orientation.unlock(); } catch { /* nada que soltar */ } if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }

// 2. Preparar
const elegirPose = p => { document.querySelector(`[name=pose][value=${p}]`).checked = true; };
function verPose() {
  const min = anguloMinimo(lente(), pose());
  $('pista').textContent = (pose() === 'cabeza' ? 'La pantalla se girará sola al mover el brazo. ' : '') + (min ? `El brazo bajará hasta ${min}°.` : 'El brazo bajará hasta 0°.');
}
for (const r of document.querySelectorAll('[name=tam]')) r.onchange = () => {
  $('lente').textContent = lente() + ' mm';
  if (pose() !== 'horizontal') elegirPose(lente() <= 100 ? 'cabeza' : 'derecho');
  verPose();
};
for (const r of document.querySelectorAll('[name=pose]')) r.onchange = verPose;
verPose();
accion('mover', async () => {
  if (!base.conectada) await base.enlazar();
  avisar('Moviendo el brazo…');
  await base.lente(lente());
  await base.origen();
  await base.mover(0, 45);
  girar(pose() === 'cabeza');
  ir(3);
  await verCamara();
});

// 3. Ajustar la imagen
async function abrirCamara() {
  try { await camara.abrir(); } catch (e) {
    throw falla(e.name === 'NotAllowedError' ? 'Falta el permiso de cámara. Actívalo en los ajustes de Chrome para esta página.' : 'No se pudo abrir la cámara. Cierra otras apps que la estén usando.');
  }
}
const verCamara = async () => { if (!camara.lista) await abrirCamara(); $('visor').hidden = false; $('s3a').hidden = true; $('s3b').hidden = false; };
accion('camara', verCamara);
async function probarFoto() {
  avisar('Tomando una foto de prueba…');
  const { img, datos } = await camara.foto(), c = $('recorte');
  c.getContext('2d').drawImage(img, (img.width - 800) / 2, (img.height - 600) / 2, 800, 600, 0, 0, 800, 600);
  img.close();
  avisar(datos.brillo < 45 ? 'La foto sale oscura. ¿Está encendida la luz?' : '', datos.brillo < 45);
}
accion('ajustar', async () => {
  avisar('Ajustando enfoque y luz…');
  camara.olvidarCompensacion(); $('luz').value = 0;
  foco = await camara.ajustar();
  $('foco').parentElement.hidden = !camara.enfocable; $('luz').parentElement.hidden = !camara.exponible;
  if (camara.enfocable) { const [a, b] = camara.rangoFoco; Object.assign($('foco'), { min: -b, max: -a, step: (b - a) / 200 }); $('foco').value = -foco; }
  $('s3c').hidden = false;
  await probarFoto();
});
$('foco').oninput = () => camara.enfocar(foco = -$('foco').value);
$('luz').oninput = () => camara.compensar(+$('luz').value);
accion('muestra', probarFoto);
accion('nitida', async () => ir(4));

// 4. Calidad y carpeta
$('programas').innerHTML = Object.entries(PROGRAMAS).map(([k, p]) => {
  const n = p.fotos * p.alturas.length;
  return `<label><input type="radio" name="prog" value="${k}"${k === 'normal' ? ' checked' : ''}><span><b>${p.nombre}</b>${n} fotos<br>unos ${Math.ceil(n * 3 / 60)} min</span></label>`;
}).join('');
const dos = n => String(n).padStart(2, '0');
const fechaLocal = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}_${dos(d.getHours())}-${dos(d.getMinutes())}-${dos(d.getSeconds())}`;
accion('carpeta', async () => {
  if (!window.showDirectoryPicker) throw falla('Este navegador no puede guardar en una carpeta. Actualiza Chrome.');
  raiz = await showDirectoryPicker({ mode: 'readwrite', id: 'mesoscopio' });
  $('nombre').textContent = 'Se guardará en: ' + raiz.name;
  $('carpeta').textContent = 'Cambiar la carpeta';
  seguirListo();
});
async function escribir(nombre, datos) {
  const a = await (await carpeta.getFileHandle(nombre, { create: true })).createWritable();
  try { await a.write(datos); await a.close(); } catch (e) { await a.abort().catch(() => {}); throw e; }
}
const guardarSesion = () => escribir('sesion.json', JSON.stringify(sesion, null, 1));
$('iniciar').onclick = async () => {
  $('iniciar').disabled = true;
  await fijarPantalla();
  try {
    if (pasada === 1) {
      carpeta = await raiz.getDirectoryHandle('mesoscopio_' + fechaLocal(new Date()), { create: true });
      sesion = { version: 1, inicio: new Date().toISOString(), lente_mm: lente(), fotos: [] };
    }
    sesion.camara = camara.ajustes; sesion.celular = pose(); sesion.programa = programa();
    await guardarSesion();
    await capturar();
  } catch (e) { console.warn(e); avisar(MOTIVOS[e.motivo] ?? 'No se pudo empezar: ' + e.message, true); }
  finally { $('iniciar').disabled = false; soltarPantalla(); }
};

// 5. Capturar
const ver = (hechas, total, t0) => {
  $('hechas').textContent = hechas; $('total').textContent = total; $('barra').value = hechas / total;
  const min = hechas > 2 ? (performance.now() - t0) / hechas * (total - hechas) / 60000 : 0;
  $('resta').textContent = min > 0 ? (min < 1 ? 'Falta menos de 1 minuto' : `Faltan unos ${Math.ceil(min)} min`) : '';
};
async function despierta() { try { bloqueo = await navigator.wakeLock?.request('screen'); } catch { /* sigue sin bloqueo */ } }
async function capturar() {
  const lista = posiciones(programa(), lente(), pose());
  ir(5);
  $('durante').hidden = false; $('fin').hidden = true; $('pausa').textContent = 'Pausar'; $('t5').textContent = 'Capturando';
  let t0 = performance.now(), desde = 0;
  captura = new Captura({ base, camara, lista, pasada,
    guardar: async (nombre, blob, datos) => {
      await escribir(nombre, blob);
      sesion.fotos.push(datos);
      if (sesion.fotos.length % 10 === 0) await guardarSesion();
    },
    alAvanzar: (h, n) => ver(h, n, t0),
    alPausar: (p, motivo) => {
      if (p) desde = performance.now(); else t0 += performance.now() - desde;
      $('pausa').textContent = p ? 'Seguir' : 'Pausar'; $('t5').textContent = p ? 'En pausa' : 'Capturando';
      avisar(motivo, !!motivo);
    } });
  const esta = captura;
  ver(0, lista.length, t0);
  await despierta();
  let completa = false, error = null;
  try {
    for (let s = 5; s > 0 && !esta.parada; s--) { avisar(`Empieza en ${s}. No toques el celular.`); await espera(1000); }
    avisar('');
    t0 = performance.now();
    completa = await esta.correr();
  } catch (e) { console.warn(e); error = e; }
  captura = null;
  bloqueo?.release().catch(() => {}); bloqueo = null;
  sesion.fin = new Date().toISOString();
  try { await guardarSesion(); } catch (e) { error ??= e; }
  if (completa) await base.mover(lista.at(-1).plato, 89).catch(() => {});  // deja libre el objeto
  let guardadas = 0;
  for await (const n of carpeta.keys()) if (n.endsWith('.jpg')) guardadas++;
  $('durante').hidden = true; $('fin').hidden = false; $('resta').textContent = '';
  $('voltear').textContent = completa ? 'Voltear el objeto y repetir' : 'Empezar otra vez';
  $('t5').textContent = completa ? 'Captura terminada' : 'Captura detenida';
  const falta = guardadas !== sesion.fotos.length;
  $('resumen').textContent = `Hay ${guardadas} fotos en la carpeta ${carpeta.name}.` + (falta ? ` Deberían ser ${sesion.fotos.length}: revisa la carpeta.` : '');
  avisar(error ? MOTIVOS[error.motivo] ?? 'La captura se detuvo: ' + error.message : '', !!error);
  repetir = completa || pasada > 1 ? pasada + 1 : 1;  // no se borran fotos ya tomadas
}
let repetir = 1;
$('pausa').onclick = () => { if (captura?.pausada) captura.seguir(); else captura?.pausar(); };
async function pararCaptura() { await captura?.parar(); }
$('parar').onclick = pararCaptura;
// Voltear conserva la carpeta; el brazo busca el origen y se vuelve a ajustar la imagen.
const preparar = n => { pasada = n; $('s3c').hidden = true; ir(2); };
$('voltear').onclick = () => { const n = repetir; preparar(n); if (n > 1 && $('voltear').textContent.startsWith('Voltear')) avisar('Voltea el objeto y céntralo otra vez en el plato.'); };
$('otro').onclick = () => preparar(1);

// Si se cambia de app la cámara se congela: mejor pausar que guardar fotos repetidas.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) captura?.pausar('La página quedó en segundo plano. Pulsa Seguir.');
  else if (captura) despierta();
});
addEventListener('beforeunload', e => { if (captura) e.preventDefault(); });
