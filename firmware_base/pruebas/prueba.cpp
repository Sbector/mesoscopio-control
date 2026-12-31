// g++ -std=c++17 -Wall -Wextra -Werror pruebas/prueba.cpp -o /tmp/prueba && /tmp/prueba
#include "../protocolo.h"
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
using namespace meso;
#define VER(c) do { if (!(c)) { printf("FALLA linea %d: %s\n", __LINE__, #c); exit(1); } } while (0)

struct Sim : Aparato {
  uint32_t t = 0; bool tel = true, roto = false, pegado = false;
  double real = 30;  // ángulo verdadero del brazo
  long b = 0, bd = 0, bv = 1, pl = 0, pd = 0;
  double minReal = 999, maxReal = -999; int malas = 0;
  std::vector<std::pair<long, double>> fotos;
  uint32_t ms() override { return t; }
  bool interruptor() override { return pegado || (!roto && real >= 91.5); }
  bool telefono() override { return tel; }
  long brazo() override { return b; }
  void fijarBrazo(long x) override { b = bd = x; }
  void moverBrazo(long d, long v) override { bd = d; bv = v; }
  long plato() override { return pl; }
  void moverPlato(long d) override { pd = d; }
  void fijarPlato(long x) override { pl = pd = x; }
  bool moviendo() override { return b != bd || pl != pd; }
  void parar() override { bd = b; pd = pl; }
  void disparar() override { if (moviendo()) malas++; fotos.push_back({pl, real}); }
  void tic() {
    t++;
    long n = fmax(1, bv / 1000);
    for (long i = 0; i < n && b != bd; i++) { int s = bd > b ? 1 : -1; b += s; real += s / PASOS_GRADO_BRAZO; }
    for (int i = 0; i < 2 && pl != pd; i++) pl += pd > pl ? 1 : -1;
    minReal = fmin(minReal, real); maxReal = fmax(maxReal, real);
  }
};
void correr(Sim& s, Captura& c, long n) { while (n--) { s.tic(); c.actualizar(); } }
template <class F> void hasta(Sim& s, Captura& c, F f) { for (long i = 0; i < 3000000; i++) { if (f()) return; s.tic(); c.actualizar(); } VER(!"tiempo agotado"); }

std::vector<std::string> salida;
void guardar(const char* s) { salida.push_back(s); }
void probarProtocolo() {
  Sim s; Captura c(s); Protocolo p(c, s, guardar);
  auto pide = [&](const char* o, const char* espera) {
    size_t antes = salida.size();
    p.recibir(o);
    std::string id = std::string(o).substr(0, std::string(o).find(' ')) + " ";
    for (long i = 0; i < 200000; i++) {
      for (size_t k = antes; k < salida.size(); k++) if (salida[k].rfind(id, 0) == 0) {
        if (salida[k] != espera) { printf("%s -> %s, se esperaba %s\n", o, salida[k].c_str(), espera); exit(1); }
        return;
      }
      s.tic(); c.actualizar(); p.actualizar();
    }
    VER(!"sin respuesta");
  };
  pide("1 HOLA", "1 HOLA 1 140");
  pide("2 MOVER 0 45", "2 ERROR origen");
  pide("3 ORIGEN", "3 LISTO 0.00 89.00");
  pide("4 MOVER 90 45", "4 LISTO 90.00 45.00");
  long antes = s.pl; pide("4 MOVER 90 45", "4 LISTO 90.00 45.00"); VER(s.pl == antes);
  pide("5 MOVER 99.0 0", "5 LISTO 99.00 0.00");
  pide("6 MOVER 99.0 -1", "6 ERROR limites");
  pide("7 LENTE 100", "7 LISTO 99.00 0.00");
  pide("8 MOVER 99 5", "8 ERROR limites");
  pide("9 LENTE 130", "9 ERROR limites");
  pide("10 BAILAR", "10 ERROR formato");
  p.recibir("11 MOVER 0 80"); pide("12 MOVER 5 80", "12 ERROR ocupada");
  pide("13 PARAR", "13 LISTO 99.00 0.00");
  VER(salida[salida.size() - 2] == "11 ERROR parada");
  pide("14 MOVER 0 45", "14 ERROR origen");
  s.pegado = true; pide("15 ORIGEN", "15 ERROR interruptor"); s.pegado = false;
  p.reiniciar(); pide("1 HOLA", "1 HOLA 1 100");
  salida.clear(); p.recibir(""); p.recibir("hola"); p.recibir("-"); VER(salida.size() == 3 && salida[0] == "0 ERROR formato");
}

int main() {
  probarProtocolo();
  for (auto& p : PROGRAMAS) VER(200 % p.fotosPorVuelta == 0);
  for (int prog = 0; prog < 3; prog++) for (int d = 100; d <= 180; d += 20) for (double ini : {0.0, 45.0, 90.0, 92.0}) {
    Sim s; s.real = ini; Captura c(s); c.programa = prog; c.distancia = d;
    c.iniciar();
    hasta(s, c, [&] { return c.estado() == Estado::Capturando; });
    s.minReal = s.real;
    hasta(s, c, [&] { return c.estado() != Estado::Capturando; });
    VER(c.estado() == Estado::Lista);
    VER((int)s.fotos.size() == c.total() && s.malas == 0);
    VER(s.minReal >= anguloMinimo(d) - 0.05);
    VER(s.maxReal < 95);
    int n = PROGRAMAS[prog].fotosPorVuelta;
    for (size_t i = 0; i < s.fotos.size(); i++) {
      VER(s.fotos[i].first == (long)i * 3200 / n);
      VER(fabs(s.fotos[i].second - fmax(PROGRAMAS[prog].angulo[i / n], anguloMinimo(d))) < 0.05);
    }
    correr(s, c, 60000); VER(c.estado() == Estado::Lista);
  }
  { Sim s; s.roto = true; Captura c(s); c.buscarOrigen(); hasta(s, c, [&] { return c.estado() == Estado::Error; }); VER(c.falla() == Falla::InterruptorNoHallado); }
  { Sim s; s.pegado = true; Captura c(s); c.buscarOrigen(); hasta(s, c, [&] { return c.estado() == Estado::Error; }); VER(c.falla() == Falla::InterruptorPegado); }
  { Sim s; Captura c(s); VER(!c.mover(0, 45)); c.buscarOrigen(); hasta(s, c, [&] { return c.estado() == Estado::Lista && !s.moviendo(); }); correr(s, c, 2);
    VER(!c.mover(0, 91)); VER(!c.mover(0, -1)); VER(!c.mover(NAN, 10)); VER(!c.mover(0, NAN)); c.distancia = 100; VER(!c.mover(0, 5)); c.distancia = 140;
    VER(c.mover(90, 0)); hasta(s, c, [&] { return !s.moviendo(); }); VER(s.pl == 800 && fabs(s.real) < 0.05);
    s.pegado = true; correr(s, c, 1); VER(c.falla() == Falla::LimiteInesperado); }
  { Sim s; s.tel = false; Captura c(s); c.iniciar(); VER(c.falla() == Falla::SinTelefono && !c.ocupada()); }
  { Sim s; Captura c(s); c.iniciar(); hasta(s, c, [&] { return c.fotos() == 10; });  // pausa
    c.pausar(); correr(s, c, 20000); VER(c.fotos() == 10); c.iniciar();
    hasta(s, c, [&] { return c.fotos() == 20; }); s.tel = false;                        // se va el teléfono
    hasta(s, c, [&] { return c.estado() == Estado::Pausada; }); VER(c.fotos() == 20);
    s.tel = true; c.iniciar(); hasta(s, c, [&] { return c.estado() == Estado::Lista; });
    VER((int)s.fotos.size() == c.total()); for (size_t i = 0; i < s.fotos.size(); i++) VER(s.fotos[i].first == (long)i * 80); }
  { Sim s; Captura c(s); c.iniciar(); hasta(s, c, [&] { return c.fotos() == 5; }); c.parar(); VER(c.estado() == Estado::SinOrigen); correr(s, c, 20000); VER(c.fotos() == 5); }
  puts("Todas las pruebas pasaron");
}
