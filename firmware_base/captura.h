// Lógica de captura sin dependencias de Arduino: se prueba en la computadora.
#pragma once
#include <math.h>
#include <stdint.h>

namespace meso {

constexpr long PASOS_VUELTA = 3200;           // 200 pasos x 1/16 (A4988, MS1-3 en alto)
constexpr double PASOS_GRADO_BRAZO = 3200.0 * 48 / 360;  // sinfín 1:48
constexpr double ANGULO_INTERRUPTOR = 91.5;   // medir en el aparato armado
constexpr double ANGULO_MAX = 90;

struct Programa {
  const char* nombre;
  int fotosPorVuelta;  // divisor de 200: cada parada cae en un paso completo del motor
  int alturas;
  double angulo[5];    // de arriba hacia abajo
};
constexpr Programa PROGRAMAS[] = {
    {"rapido", 25, 3, {65, 40, 15}},
    {"normal", 40, 4, {75, 50, 25, 5}},
    {"detallado", 50, 5, {80, 60, 40, 20, 0}},
};

inline bool distanciaValida(int mm) { return mm >= 100 && mm <= 180 && mm % 20 == 0; }
// A 100 mm el marco choca con el plato por debajo de 10 grados.
inline double anguloMinimo(int mm) { return mm <= 100 ? 10 : 0; }
inline long pasosBrazo(double grados) { return lround(grados * PASOS_GRADO_BRAZO); }
inline double gradosBrazo(long pasos) { return pasos / PASOS_GRADO_BRAZO; }

struct Aparato {  // lo que el hardware debe ofrecer
  virtual uint32_t ms() = 0;
  virtual bool interruptor() = 0;  // true = pulsado o cable roto
  virtual bool telefono() = 0;     // control remoto Bluetooth conectado
  virtual long brazo() = 0;
  virtual void fijarBrazo(long pasos) = 0;
  virtual void moverBrazo(long destino, long pasosPorSegundo) = 0;
  virtual long plato() = 0;
  virtual void moverPlato(long destino) = 0;
  virtual void fijarPlato(long pasos) = 0;
  virtual bool moviendo() = 0;
  virtual void parar() = 0;        // paro inmediato
  virtual void disparar() = 0;
};

enum class Estado { SinOrigen, Buscando, Lista, Capturando, Pausada, Error };
enum class Falla { Ninguna, InterruptorPegado, InterruptorNoHallado, LimiteInesperado, SinTelefono };

class Captura {
 public:
  explicit Captura(Aparato& a) : a_(a) {}

  int programa = 1;
  int distancia = 140;
  uint32_t reposoMs = 700;   // que se apague la vibración
  uint32_t guardadoMs = 1800;  // que la cámara guarde la foto

  Estado estado() const { return estado_; }
  Falla falla() const { return falla_; }
  int fotos() const { return fotos_; }
  int total() const { return p().fotosPorVuelta * p().alturas; }
  bool ocupada() const { return estado_ == Estado::Buscando || estado_ == Estado::Capturando || estado_ == Estado::Pausada; }

  void buscarOrigen() {
    if (ocupada()) return;
    falla_ = Falla::Ninguna;
    capturarAlTerminar_ = false;
    empezarOrigen();
  }

  void iniciar() {
    if (estado_ == Estado::Pausada) { reanudar(); return; }
    if (ocupada()) return;
    falla_ = Falla::Ninguna;
    if (!a_.telefono()) { falla_ = Falla::SinTelefono; return; }
    capturarAlTerminar_ = true;
    if (estado_ == Estado::Lista) empezarCaptura(); else empezarOrigen();
  }

  // Termina el movimiento en curso y espera.
  void pausar() { if (estado_ == Estado::Capturando) estado_ = Estado::Pausada; }

  // Un paro brusco puede perder pasos: se exige buscar el origen otra vez.
  void parar() {
    a_.parar();
    estado_ = Estado::SinOrigen;
    capturarAlTerminar_ = false;
  }

  // Movimiento manual. Devuelve false si no se puede.
  bool mover(double gradosPlato, double gradosBrazo) {
    if (estado_ != Estado::Lista || a_.moviendo()) return false;
    if (!(gradosBrazo >= anguloMinimo(distancia) && gradosBrazo <= ANGULO_MAX)) return false;
    if (!(fabs(gradosPlato) <= 3600)) return false;
    a_.moverPlato(lround(gradosPlato * PASOS_VUELTA / 360));
    a_.moverBrazo(pasosBrazo(gradosBrazo), RAPIDO);
    return true;
  }

  void actualizar() {
    if (estado_ == Estado::Buscando) { actualizarOrigen(); return; }
    bool vigila = estado_ == Estado::Lista || estado_ == Estado::Capturando || estado_ == Estado::Pausada;
    if (vigila && !saliendo_ && a_.interruptor()) { fallar(Falla::LimiteInesperado); return; }
    if (saliendo_ && !a_.moviendo()) saliendo_ = false;
    if (estado_ == Estado::Capturando) actualizarCaptura();
  }

 private:
  static constexpr long RAPIDO = 3400, LENTO = 427;  // unos 8 y 1 grados por segundo
  enum class Fase { Soltar, Subir, Retroceder, Afinar };
  enum class Paso { Mover, Viajar, Reposar, Guardar };

  const Programa& p() const { return PROGRAMAS[programa]; }
  void fallar(Falla f) { a_.parar(); falla_ = f; estado_ = Estado::Error; capturarAlTerminar_ = false; }

  void empezarOrigen() {
    estado_ = Estado::Buscando;
    saliendo_ = false;
    if (a_.interruptor()) { fase_ = Fase::Soltar; a_.moverBrazo(a_.brazo() - pasosBrazo(6), RAPIDO / 2); }
    else subir();
  }
  void subir() { fase_ = Fase::Subir; a_.moverBrazo(a_.brazo() + pasosBrazo(100), RAPIDO / 2); }

  void actualizarOrigen() {
    switch (fase_) {
      case Fase::Soltar:
        if (a_.moviendo()) return;
        if (a_.interruptor()) fallar(Falla::InterruptorPegado); else subir();
        return;
      case Fase::Subir:
        if (a_.interruptor()) {
          a_.parar();
          fase_ = Fase::Retroceder;
          a_.moverBrazo(a_.brazo() - pasosBrazo(3), RAPIDO / 2);
        } else if (!a_.moviendo()) fallar(Falla::InterruptorNoHallado);
        return;
      case Fase::Retroceder:
        if (a_.moviendo()) return;
        if (a_.interruptor()) { fallar(Falla::InterruptorPegado); return; }
        fase_ = Fase::Afinar;
        a_.moverBrazo(a_.brazo() + pasosBrazo(5), LENTO);
        return;
      case Fase::Afinar:
        if (a_.interruptor()) {
          a_.parar();
          a_.fijarBrazo(pasosBrazo(ANGULO_INTERRUPTOR));
          a_.fijarPlato(0);
          estado_ = Estado::Lista;
          saliendo_ = true;  // sigue pulsado hasta bajar a 90
          a_.moverBrazo(pasosBrazo(ANGULO_MAX - 1), RAPIDO / 2);
          if (capturarAlTerminar_) empezarCaptura();
        } else if (!a_.moviendo()) fallar(Falla::InterruptorNoHallado);
        return;
    }
  }

  void empezarCaptura() {
    fotos_ = 0;
    base_ = a_.plato();
    paso_ = Paso::Mover;
    estado_ = Estado::Capturando;
  }
  void reanudar() {
    if (!a_.telefono()) { falla_ = Falla::SinTelefono; return; }
    falla_ = Falla::Ninguna;
    if (paso_ == Paso::Reposar) desde_ = a_.ms();
    estado_ = Estado::Capturando;
  }

  void actualizarCaptura() {
    switch (paso_) {
      case Paso::Mover: {
        if (a_.moviendo()) return;
        if (fotos_ >= total()) {
          estado_ = Estado::Lista;
          capturarAlTerminar_ = false;
          a_.moverBrazo(pasosBrazo(ANGULO_MAX - 1), RAPIDO);  // deja libre el objeto
          return;
        }
        double ang = fmax(p().angulo[fotos_ / p().fotosPorVuelta], anguloMinimo(distancia));
        a_.moverPlato(base_ + (long)fotos_ * (PASOS_VUELTA / p().fotosPorVuelta));
        a_.moverBrazo(pasosBrazo(ang), RAPIDO);
        paso_ = Paso::Viajar;
        return;
      }
      case Paso::Viajar:
        if (a_.moviendo()) return;
        desde_ = a_.ms();
        paso_ = Paso::Reposar;
        return;
      case Paso::Reposar:
        if (a_.ms() - desde_ < reposoMs) return;
        if (!a_.telefono()) { falla_ = Falla::SinTelefono; estado_ = Estado::Pausada; return; }
        a_.disparar();
        fotos_++;
        desde_ = a_.ms();
        paso_ = Paso::Guardar;
        return;
      case Paso::Guardar:
        if (a_.ms() - desde_ >= guardadoMs) paso_ = Paso::Mover;
        return;
    }
  }

  Aparato& a_;
  Estado estado_ = Estado::SinOrigen;
  Falla falla_ = Falla::Ninguna;
  Fase fase_ = Fase::Subir;
  Paso paso_ = Paso::Mover;
  bool capturarAlTerminar_ = false, saliendo_ = false;
  int fotos_ = 0;
  long base_ = 0;
  uint32_t desde_ = 0;
};

}  // namespace meso
