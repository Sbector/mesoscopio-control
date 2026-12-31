# Cambios de hardware del mesoscopio mínimo (sobre la v4)

31 de diciembre de 2026.
Los cálculos de choques salen de las medidas de las láminas v4, no del modelo 3D: hay que comprobarlos en el CAD.

## Cambios pedidos

1. **Recorrido del brazo de 0° a 90°** (antes de 10° a 90°).
2. **Interruptor de límite** tipo KW4-5, palanca con rodillo, 3 pines (SPDT).
3. **Drivers A4988** (StepStick) en lugar de los TMC2209.
4. **Conservar las 5 distancias del lente (100 a 180 mm).** Las cortas son para objetos muy pequeños. La cámara enfoca desde 8 cm.

## 1. Brazo de 0° a 90°

- [ ] Rebajar o mover lo que hoy limite el brazo a 10° por abajo.
- [ ] Mover el tope mecánico de arriba de "cerca de 90°" a unos **95°**, para que el brazo llegue a 90° reales y quede sitio para el interruptor.
- [ ] Agregar un tope mecánico abajo, a unos **-2°**, para proteger el módulo si se pierden pasos.
- [ ] Comprobar choques a 0° en las 5 distancias, con el teléfono en horizontal y en vertical. Con el brazo a 0° el centro del módulo queda a 116 mm de la mesa y el borde inferior del marco (Ø126) a unos 53 mm. El plato está a 66 mm.

| Lente a pivote | Frente del marco al centro del plato, a 0° | Resultado estimado |
| --- | --- | --- |
| 100 mm | 60 mm | **Choca** con el plato (radio 70). Mínimo 10°, como en la v4 |
| 120 mm | 80 mm | Libra la caja (72.5 mm) por unos 7 mm: es lo más justo, revisar |
| 140 mm | 100 mm | Libre |
| 160 mm | 120 mm | Libre |
| 180 mm | 140 mm | Libre |

- [ ] No hace falta que 100 mm llegue a 0°: el programa limita esa distancia a 10°. Si se quiere, habría que reducir el plato o el módulo.
- [ ] Revisar la holgura con la mesa a 0°. La mordaza que más baja queda a unos 33 mm de la mesa (estimado de la lámina 2).
- [ ] Dejar cable suficiente en el brazo para los 90° completos.

## 2. Interruptor de límite

- [ ] Ponerlo en el extremo de **90°**. Al buscar el origen el módulo se aleja del objeto, así que no puede golpearlo.
- [ ] Debe accionarse entre **91° y 92°**, después de la posición de trabajo de 90° y antes del tope mecánico de 95°.
- [ ] Comprobar que la palanca aguanta el recorrido desde que acciona hasta los 95° sin llegar a su fondo. El interruptor no debe hacer de tope.
- [ ] Accionarlo con una leva o pestaña del brazo lo más lejos posible del pivote. A 40 mm del pivote, 1° son 0.7 mm.
- [ ] Montarlo en la torre con agujeros ranurados (unos ±2 mm) para ajustar el punto de disparo.
- [ ] Medir el interruptor real antes de modelar el soporte. No confirmé las medidas del modelo KW4-5.
- [ ] Cablear **COM a GND** y **NC al pin GPIO 23**. NO queda libre. Así, un cable suelto se detecta igual que un interruptor pulsado y el motor se detiene.
- [ ] Identificar COM, NC y NO con el multímetro: COM y NC tienen continuidad sin pulsar.
- [ ] Resistencia de 10 kΩ de GPIO 23 a 3.3 V y condensador de 100 nF de GPIO 23 a GND, junto al ESP32. Llevar el cable separado de los del motor.

## 3. Drivers A4988

- [ ] Cambiar los 2 TMC2209 por 2 A4988 y rehacer la placa. No comparten el cableado de configuración: el A4988 no usa UART.
- [ ] VDD a **3.3 V** del ESP32. VMOT a 12 V. GND común.
- [ ] MS1, MS2 y MS3 a 3.3 V (1/16 de paso).
- [ ] Unir RESET con SLEEP en cada driver.
- [ ] Un electrolítico de **100 µF, 25 V o más**, entre VMOT y GND junto a cada driver (el mínimo recomendado es 47 µF).
- [ ] Resistencia de 10 kΩ de cada EN a 3.3 V, para que los motores queden sueltos mientras arranca el ESP32.
- [ ] Disipador en cada A4988 y ranuras de ventilación en la caja. Sin disipador el límite es de alrededor de 1 A.
- [ ] Dejar accesible el potenciómetro de cada driver.
- [ ] Ajustar a **0.8 A** para empezar: VREF = 8 × 0.8 × R. Leer el valor de las resistencias de detección en la placa, porque cambia entre fabricantes:

| Marca en la resistencia | Valor | VREF para 0.8 A |
| --- | --- | --- |
| R050 | 0.050 Ω | 0.32 V |
| R068 | 0.068 Ω | 0.44 V |
| R100 | 0.100 Ω | 0.64 V |

- [ ] Nunca conectar ni desconectar un motor con el driver encendido: puede destruirlo.

Fuente de los datos del driver: https://www.pololu.com/product/1182

## 4. Pines del ESP32 DevKit

| Función | GPIO |
| --- | --- |
| Plato STEP / DIR / EN | 25 / 26 / 27 |
| Brazo STEP / DIR / EN | 32 / 33 / 13 |
| Interruptor de límite (NC) | 23 |
| Botón de control, a GND | 22 |
| LED de estado, con resistencia de 330 Ω a GND | 21 |
| Reservado para controlar la luz más adelante | 19 |

- [ ] Agregar a la caja un **botón pulsador** normalmente abierto y un **LED**. Iniciar, pausar y parar se hacen desde ahí.
- [ ] Dejar el puerto USB del ESP32 accesible sin desarmar la caja.

## 5. Objetos pequeños

El brazo gira alrededor de un punto 50 mm por encima del plato. Un objeto pequeño puesto directamente en el plato queda por debajo de ese punto y, a 0°, fuera del centro de la foto.

- [ ] Diseñar pedestales negro mate de **20, 30 y 40 mm** que se centren en el plato. La altura ideal es 50 mm menos la mitad de la altura del objeto.

Tamaño máximo para que la superficie quede a 80 mm o más del lente, con el objeto centrado:

| Lente a pivote | Diámetro máximo | Altura máxima sobre el plato, con vista a 90° |
| --- | --- | --- |
| 100 mm | 40 mm | 70 mm |
| 120 mm | 80 mm | 90 mm |
| 140 mm | 110 mm (límite del aparato) | 110 mm |
| 160 mm | 110 mm | 130 mm |
| 180 mm | 110 mm | 150 mm |

- [ ] Marcar en el brazo cada par de agujeros con su distancia y su diámetro máximo.

## Lo que no cambia

Motores 17HS16-2004S1, sinfín 1:48, plato directo, fuente de 12 V y 2 A, convertidor a 5 V, luz con interruptor propio y filtro girado a mano.

## Qué necesita saber el software al terminar

1. El ángulo real al que acciona el interruptor.
2. El ángulo mínimo seguro en cada una de las 5 distancias.
3. Si cambió algún pin.
