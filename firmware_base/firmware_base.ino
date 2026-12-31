// Base del mesoscopio: motores (A4988), interruptor de límite, botón y disparo por Bluetooth.
#include <Arduino.h>
#include <FastAccelStepper.h>
#include <NimBLEDevice.h>
#include <NimBLEHIDDevice.h>
#include <Preferences.h>
#include <esp_mac.h>
#include "protocolo.h"

using namespace meso;

constexpr uint8_t PLATO_STEP = 25, PLATO_DIR = 26, PLATO_EN = 27;
constexpr uint8_t BRAZO_STEP = 32, BRAZO_DIR = 33, BRAZO_EN = 13;
constexpr uint8_t LIMITE = 23, BOTON = 22, LED = 21;
constexpr bool INVERTIR_PLATO = false, INVERTIR_BRAZO = false;  // cambiar si gira al revés

FastAccelStepperEngine motores;
FastAccelStepper *mPlato, *mBrazo;
Preferences memoria;

// ---------- Disparo: la base se presenta como un control de volumen Bluetooth ----------
const uint8_t MAPA_HID[] = {
    0x05, 0x0C, 0x09, 0x01, 0xA1, 0x01, 0x85, 0x01,  // control de consumo, informe 1
    0x15, 0x00, 0x25, 0x01, 0x09, 0xE9, 0x75, 0x01, 0x95, 0x01, 0x81, 0x02,  // subir volumen
    0x95, 0x07, 0x81, 0x03, 0xC0};
NimBLECharacteristic* informe;
volatile bool conectado = false;  // celular emparejado como control remoto
volatile uint16_t idControl = 0xFFFF;

// ---------- Webapp ----------
#define SERVICIO_WEB "6d65736f-0001-4d65-8000-5c6f70696f01"
#define ORDEN_WEB "6d65736f-0002-4d65-8000-5c6f70696f01"
#define AVISO_WEB "6d65736f-0003-4d65-8000-5c6f70696f01"
constexpr size_t LARGO_ORDEN = 48, LARGO_AVISO = 64;
QueueHandle_t ordenes, salientes;
NimBLECharacteristic* aviso;
volatile bool web = false, webNueva = false, suscrita = false;
volatile uint32_t suscritaEn = 0;
volatile uint16_t idWeb = 0xFFFF;
void enviarWeb(const char* s) {
  if (!web) return;
  if (suscrita) { aviso->notify((const uint8_t*)s, strlen(s)); return; }
  char t[LARGO_AVISO] = "";  // sin avisos: la webapp los recoge leyendo
  strlcpy(t, s, sizeof t);
  if (xQueueSend(salientes, t, 0) != pdTRUE) { char viejo[LARGO_AVISO]; xQueueReceive(salientes, viejo, 0); xQueueSend(salientes, t, 0); }
}

struct Conexion : NimBLEServerCallbacks {
  void onConnect(NimBLEServer*, NimBLEConnInfo&) override { Serial.println("Bluetooth: conectado"); NimBLEDevice::startAdvertising(); }
  void onDisconnect(NimBLEServer*, NimBLEConnInfo& i, int motivo) override {
    Serial.printf("Bluetooth: desconectado (%d)\n", motivo);
    if (i.getConnHandle() == idControl) { conectado = false; idControl = 0xFFFF; }
    if (i.getConnHandle() == idWeb) { web = false; suscrita = false; idWeb = 0xFFFF; }
    NimBLEDevice::startAdvertising();
  }
  void onAuthenticationComplete(NimBLEConnInfo& i) override {
    if (i.isEncrypted()) { idControl = i.getConnHandle(); conectado = true; }
  }
};

struct Ordenes : NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo& i) override {
    // La primera orden también abre la sesión, por si el aviso de suscripción no llega.
    if (i.getConnHandle() != idWeb) { idWeb = i.getConnHandle(); webNueva = true; }
    web = true;
    char t[LARGO_ORDEN] = "";
    strlcpy(t, c->getValue().c_str(), sizeof t);
    xQueueSend(ordenes, t, 0);  // se atiende en loop(), no en la tarea de Bluetooth
  }
};
struct Avisos : NimBLECharacteristicCallbacks {
  void onSubscribe(NimBLECharacteristic*, NimBLEConnInfo& i, uint16_t v) override {
    if (v) { Serial.println("Bluetooth: webapp lista"); idWeb = i.getConnHandle(); suscritaEn = millis(); suscrita = true; web = true; webNueva = true; }
    else if (i.getConnHandle() == idWeb) { web = false; suscrita = false; idWeb = 0xFFFF; }
  }
  void onRead(NimBLECharacteristic* c, NimBLEConnInfo&) override {
    char t[LARGO_AVISO] = "";
    xQueueReceive(salientes, t, 0);
    c->setValue((const uint8_t*)t, strlen(t));
  }
};

// Dos modos separados. Con "web" la base no se empareja: Android mezclaba el control remoto con la webapp.
// Con "control" dispara la cámara normal del celular y sí se empareja.
bool modoControl = false;

void iniciarBluetooth() {
  const char* nombre = modoControl ? "Mesoscopio" : "Mesoscopio Web";
  NimBLEDevice::init(nombre);
  if (!modoControl) {  // otra dirección, para que un emparejamiento anterior no estorbe
    uint8_t mac[6], dir[6];
    esp_read_mac(mac, ESP_MAC_BT);
    for (int i = 0; i < 6; i++) dir[i] = mac[5 - i];
    dir[0] ^= 0x5A;
    dir[5] |= 0xC0;
    if (!NimBLEDevice::setOwnAddr(dir) || !NimBLEDevice::setOwnAddrType(BLE_OWN_ADDR_RANDOM)) Serial.println("No se pudo fijar la direccion Bluetooth");
  }
  auto* servidor = NimBLEDevice::createServer();
  servidor->setCallbacks(new Conexion());
  auto* anuncio = NimBLEDevice::getAdvertising();
  anuncio->enableScanResponse(true);
  if (modoControl) {
    NimBLEDevice::setSecurityAuth(true, false, true);
    auto* hid = new NimBLEHIDDevice(servidor);
    informe = hid->getInputReport(1);
    hid->setManufacturer("Mesoscopio");
    hid->setPnp(0x02, 0xFFFF, 0x0001, 0x0001);
    hid->setHidInfo(0x00, 0x01);
    hid->setReportMap((uint8_t*)MAPA_HID, sizeof(MAPA_HID));
    hid->setBatteryLevel(100);
    anuncio->setAppearance(0x03C0);
    anuncio->addServiceUUID(hid->getHidService()->getUUID());
  } else {
    auto* servicio = servidor->createService(SERVICIO_WEB);
    servicio->createCharacteristic(ORDEN_WEB, NIMBLE_PROPERTY::WRITE)->setCallbacks(new Ordenes());
    aviso = servicio->createCharacteristic(AVISO_WEB, NIMBLE_PROPERTY::NOTIFY | NIMBLE_PROPERTY::READ);
    aviso->setCallbacks(new Avisos());
    anuncio->addServiceUUID(SERVICIO_WEB);
  }
  servidor->start();
  anuncio->setName(nombre);
  if (!anuncio->start()) Serial.println("No se pudo anunciar por Bluetooth");
}

// ---------- Hardware ----------
struct Base : Aparato {
  uint32_t soltarEn = 0;
  int lecturas = 0;
  bool limite = false;
  bool simulado = false;  // interruptor simulado, para probar en la mesa
  long umbral = 0;

  uint32_t ms() override { return millis(); }
  bool interruptor() override { return limite; }
  bool telefono() override { return conectado; }
  long brazo() override { return mBrazo->getCurrentPosition(); }
  void fijarBrazo(long p) override { mBrazo->setCurrentPosition(p); if (simulado) umbral = p; }
  void moverBrazo(long d, long v) override { mBrazo->setSpeedInHz(v); mBrazo->moveTo(d); }
  long plato() override { return mPlato->getCurrentPosition(); }
  void moverPlato(long d) override { mPlato->moveTo(d); }
  void fijarPlato(long p) override { mPlato->setCurrentPosition(p); }
  bool moviendo() override { return mBrazo->isRunning() || mPlato->isRunning(); }
  void parar() override {
    mBrazo->forceStop();
    mPlato->forceStop();
    while (moviendo()) delay(1);
  }
  void disparar() override {
    uint8_t v = 1;
    informe->setValue(&v, 1);
    informe->notify();
    soltarEn = millis() + 60;
  }
  void actualizar() {  // cada milisegundo
    bool v = simulado ? brazo() >= umbral : digitalRead(LIMITE) == HIGH;  // NC a GND: alto = pulsado o cable suelto
    lecturas = v == limite ? 0 : lecturas + 1;
    if (lecturas >= 4) { limite = v; lecturas = 0; }
    if (soltarEn && (int32_t)(millis() - soltarEn) >= 0) {
      uint8_t cero = 0;
      informe->setValue(&cero, 1);
      informe->notify();
      soltarEn = 0;
    }
  }
} base;

Captura captura(base);
Protocolo protocolo(captura, base, enviarWeb);

// ---------- Órdenes por USB ----------
void mostrarEstado() {
  static const char* E[] = {"sin origen", "buscando origen", "lista", "capturando", "pausada", "error"};
  static const char* F[] = {"", "interruptor pegado o cable suelto", "no se encontro el interruptor", "limite inesperado", "telefono sin conectar"};
  Serial.printf("%s | foto %d de %d | programa %s | lente %d mm | brazo %.2f | telefono %s | limite %s", E[(int)captura.estado()],
                captura.fotos(), captura.total(), PROGRAMAS[captura.programa].nombre, captura.distancia, gradosBrazo(base.brazo()),
                modoControl ? (conectado ? "si" : "no") : web ? "webapp" : "no", base.limite ? "pulsado" : "libre");
  Serial.printf(" | modo %s%s", modoControl ? "control" : "web", base.simulado ? " | INTERRUPTOR SIMULADO" : "");
  if (captura.falla() != Falla::Ninguna) Serial.printf(" | AVISO: %s", F[(int)captura.falla()]);
  Serial.println();
}

void orden(String s) {
  s.trim();
  float a, b;
  int n;
  if (s == "origen") captura.buscarOrigen();
  else if (s == "iniciar") captura.iniciar();
  else if (s == "pausa") captura.pausar();
  else if (s == "parar") captura.parar();
  else if (s == "foto") { if (conectado && !captura.ocupada()) base.disparar(); }
  else if (s == "estado") {}
  else if (s == "modo web" || s == "modo control") {
    memoria.putBool("control", s == "modo control");
    Serial.println("Reiniciando...");
    delay(200);
    ESP.restart();
  } else if (s == "mesa si" && !captura.ocupada() && !base.moviendo()) {  // solo con los motores sueltos
    captura.parar();
    base.umbral = base.brazo() + pasosBrazo(10);
    base.simulado = true;
  } else if (s == "mesa no" && !captura.ocupada()) { captura.parar(); base.simulado = false; }
  else if (sscanf(s.c_str(), "mover %f %f", &a, &b) == 2) { if (!captura.mover(a, b)) Serial.println("No se puede mover ahi ahora"); }
  else if (sscanf(s.c_str(), "lente %d", &n) == 1 && distanciaValida(n) && !captura.ocupada()) { captura.distancia = n; memoria.putInt("lente", n); }
  else if (s.startsWith("programa ") && !captura.ocupada()) {
    bool hallado = false;
    for (int i = 0; i < 3; i++) if (s.substring(9) == PROGRAMAS[i].nombre) { captura.programa = i; memoria.putInt("programa", i); hallado = true; }
    if (!hallado) Serial.println("Programas: rapido, normal, detallado");
  } else Serial.println("Ordenes: origen, iniciar, pausa, parar, foto, estado, mover PLATO BRAZO, lente 100-180, programa NOMBRE, modo web, modo control, mesa si, mesa no");
  mostrarEstado();
}

// Pulsación corta: iniciar o pausar. Larga (1.5 s): parar.
void leerBoton() {
  static bool antes = false, larga = false;
  static uint32_t desde = 0;
  bool p = digitalRead(BOTON) == LOW;
  uint32_t t = millis();
  if (p && !antes) { desde = t; larga = false; }
  if (p && !larga && t - desde > 1500) { larga = true; captura.parar(); }
  if (!p && antes && !larga && t - desde > 30) {
    if (web) enviarWeb("0 BOTON");  // la webapp decide si pausa o sigue
    else if (captura.estado() == Estado::Capturando) captura.pausar();
    else captura.iniciar();
  }
  antes = p;
}

void mostrarLed() {  // fijo: lista; lento: trabajando; rápido: error o falta algo
  bool aviso = captura.estado() == Estado::Error || captura.falla() != Falla::Ninguna;
  int periodo = aviso ? 150 : captura.ocupada() ? 800 : 0;
  digitalWrite(LED, periodo ? (millis() / periodo) % 2 : captura.estado() == Estado::Lista);
}

void setup() {
  Serial.begin(115200);
  pinMode(LIMITE, INPUT_PULLUP);
  pinMode(BOTON, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  motores.init();
  mPlato = motores.stepperConnectToPin(PLATO_STEP);
  mBrazo = motores.stepperConnectToPin(BRAZO_STEP);
  if (!mPlato || !mBrazo) { Serial.println("No se pudieron iniciar los motores"); while (true) delay(1000); }
  mPlato->setDirectionPin(PLATO_DIR, !INVERTIR_PLATO);
  mPlato->setEnablePin(PLATO_EN);
  mPlato->setAutoEnable(false);
  mPlato->enableOutputs();  // el plato se mantiene firme
  mPlato->setSpeedInHz(800);
  mPlato->setAcceleration(1600);
  mBrazo->setDirectionPin(BRAZO_DIR, !INVERTIR_BRAZO);
  mBrazo->setEnablePin(BRAZO_EN);
  mBrazo->setAutoEnable(true);  // el sinfín sostiene el brazo sin corriente
  mBrazo->setDelayToEnable(2000);
  mBrazo->setDelayToDisable(200);
  mBrazo->setSpeedInHz(1700);
  mBrazo->setAcceleration(6000);
  memoria.begin("mesoscopio");
  modoControl = memoria.getBool("control", false);
  captura.programa = constrain(memoria.getInt("programa", 1), 0, 2);
  int lente = memoria.getInt("lente", 140);
  captura.distancia = distanciaValida(lente) ? lente : 140;
  ordenes = xQueueCreate(8, LARGO_ORDEN);
  salientes = xQueueCreate(8, LARGO_AVISO);
  iniciarBluetooth();
  for (int i = 0; i < 10; i++) { base.actualizar(); delay(1); }
}

void loop() {
  static String linea;
  base.actualizar();
  leerBoton();
  if (webNueva) { webNueva = false; xQueueReset(salientes); protocolo.reiniciar(); }
  char o[LARGO_ORDEN];
  while (xQueueReceive(ordenes, o, 0) == pdTRUE) protocolo.recibir(o);
  captura.actualizar();
  // Tras suscribirse se espera un poco, para no avisar mientras el celular termina de activarlo.
  if (!suscrita || millis() - suscritaEn > 300) protocolo.actualizar();
  mostrarLed();
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') { orden(linea); linea = ""; }
    else if (linea.length() < 60) linea += c;
  }
  delay(1);
}
