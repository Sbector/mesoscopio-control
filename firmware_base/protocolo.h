// Órdenes de la webapp, una por línea: "<numero> ORDEN datos". Sin dependencias de Arduino.
// Respuestas: "<numero> LISTO <plato> <brazo>" o "<numero> ERROR <motivo>". Avisos: "0 ESTADO <estado>" y "0 BOTON".
#pragma once
#include <stdio.h>
#include <string.h>
#include "captura.h"

namespace meso {

constexpr int VERSION_PROTOCOLO = 1;

class Protocolo {
 public:
  using Enviar = void (*)(const char*);
  Protocolo(Captura& c, Aparato& a, Enviar e) : c_(c), a_(a), enviar_(e) {}

  // Al conectarse una webapp nueva, su numeración empieza de cero.
  void reiniciar() { ultimo_ = 0; pendiente_ = 0; resp_[0] = 0; previo_ = -1; }

  void recibir(const char* s) {
    unsigned n = 0;
    char o[12] = "";
    int leido = 0;
    if (sscanf(s, "%u %11s%n", &n, o, &leido) != 2 || n == 0) { enviar_("0 ERROR formato"); return; }
    if (n == ultimo_) {  // reenvío: no se repite el movimiento
      if (!pendiente_ && resp_[0]) enviar_(resp_);
      return;
    }
    const char* datos = s + leido;
    if (!strcmp(o, "PARAR")) {
      if (pendiente_) { unsigned p = pendiente_; pendiente_ = 0; char t[32]; snprintf(t, sizeof t, "%u ERROR parada", p); enviar_(t); }
      ultimo_ = n;
      c_.parar();
      listo();
      return;
    }
    if (pendiente_) { char t[32]; snprintf(t, sizeof t, "%u ERROR ocupada", n); enviar_(t); return; }
    ultimo_ = n;
    if (!strcmp(o, "HOLA")) { snprintf(resp_, sizeof resp_, "%u HOLA %d %d", n, VERSION_PROTOCOLO, c_.distancia); enviar_(resp_); return; }
    if (c_.ocupada() || a_.moviendo()) { error("ocupada"); return; }
    if (!strcmp(o, "LENTE")) {
      int d;
      if (sscanf(datos, "%d", &d) != 1 || !distanciaValida(d)) { error("limites"); return; }
      c_.distancia = d;
      listo();
    } else if (!strcmp(o, "ORIGEN")) {
      pendiente_ = n;
      c_.buscarOrigen();
    } else if (!strcmp(o, "MOVER")) {
      double p, b;
      if (sscanf(datos, "%lf %lf", &p, &b) != 2) { error("formato"); return; }
      if (c_.estado() != Estado::Lista) { error("origen"); return; }
      if (!c_.mover(p, b)) { error("limites"); return; }
      pendiente_ = n;
    } else error("formato");
  }

  void actualizar() {
    if ((int)c_.estado() != previo_) {
      static const char* E[] = {"sin_origen", "buscando", "lista", "capturando", "pausada", "error"};
      previo_ = (int)c_.estado();
      char t[32];
      snprintf(t, sizeof t, "0 ESTADO %s", E[previo_]);
      enviar_(t);
    }
    if (!pendiente_) return;
    if (c_.estado() == Estado::Error) { pendiente_ = 0; error("interruptor"); }
    else if (c_.estado() == Estado::SinOrigen) { pendiente_ = 0; error("parada"); }
    else if (c_.estado() == Estado::Lista && !a_.moviendo()) { pendiente_ = 0; listo(); }
  }

 private:
  void listo() {
    snprintf(resp_, sizeof resp_, "%u LISTO %.2f %.2f", ultimo_, a_.plato() * 360.0 / PASOS_VUELTA, gradosBrazo(a_.brazo()));
    enviar_(resp_);
  }
  void error(const char* m) { snprintf(resp_, sizeof resp_, "%u ERROR %s", ultimo_, m); enviar_(resp_); }

  Captura& c_;
  Aparato& a_;
  Enviar enviar_;
  unsigned ultimo_ = 0, pendiente_ = 0;
  int previo_ = -1;
  char resp_[64] = "";
};

}  // namespace meso
