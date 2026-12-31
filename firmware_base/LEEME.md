# Programa de la base del mesoscopio

Compilado con Arduino para ESP32 3.3.13, FastAccelStepper 2.0.2 y NimBLE-Arduino 2.6.1. La secuencia de captura y las órdenes de la webapp pasan sus pruebas en simulación. Todavía no se ha probado en un ESP32 real.

## Cargarlo con Arduino IDE

1. En el gestor de placas instala **esp32 de Espressif**, versión 3.3.13.
2. En el gestor de bibliotecas instala **FastAccelStepper 2.0.2** y **NimBLE-Arduino 2.6.1**.
3. Abre `firmware_base.ino`, elige la placa **ESP32 Dev Module** y tu puerto, y pulsa Subir.
4. Abre el monitor serie a **115200**, con fin de línea **Nueva línea**. Escribe `estado`.

## Prueba en la mesa, antes de montar nada

Haz esta prueba con los motores sueltos, sin sinfín ni brazo. Si el motor del brazo girara al revés con el aparato armado, bajaría el módulo contra el plato.

1. Con todo apagado, conecta los drivers, los motores y el interruptor según `../hardware/cambios-de-hardware.md`. No conectes ni desconectes motores con corriente.
2. Ajusta VREF en cada A4988 antes de conectar su motor.
3. Escribe `estado`: el límite debe decir `libre`. Pulsa la palanca y repite: debe decir `pulsado`. Si sale al revés, usa el contacto NC en lugar del NO.
4. Escribe `origen`. El motor del brazo gira. Pulsa la palanca: debe parar y girar al revés. Suelta enseguida. Cuando vuelva a girar lento, pulsa otra vez y suelta mientras retrocede. Debe quedar en `lista`. Si da error, es que se soltó tarde: repite `origen`.
5. Anota hacia dónde gira durante la búsqueda. Tiene que ser el sentido que **sube** el brazo. Si no, cambia `INVERTIR_BRAZO` a `true`.
6. Escribe `mover 90 45`. El plato debe girar un cuarto de vuelta.

## Probar la webapp en la mesa

Sirve sin interruptor, sin drivers y sin motores.

1. Escribe `mesa si`. El interruptor se simula. No lo uses con el brazo montado: el aparato no sabría dónde está el tope.
2. Abre la webapp en Chrome, pulsa **Conectar** y elige **Mesoscopio Web**. No lo vincules desde los ajustes de Bluetooth.
3. El monitor serie muestra `Bluetooth: conectado` y después `Bluetooth: webapp lista`.
4. Al terminar escribe `mesa no`, o reinicia la placa.

## Probar el disparo con la cámara normal

Es el otro modo de la base. Escribe `modo control` y espera a que reinicie. Para volver a la webapp, `modo web`.

1. En los ajustes de Bluetooth del celular, vincula **Mesoscopio**.
2. Abre la cámara. En sus ajustes, las teclas de volumen deben servir para tomar fotos.
3. Escribe `foto`. Debe tomar una sola foto.

## Uso

- **Botón corto:** iniciar, pausar o seguir. **Botón largo (1.5 s):** parar. Después de parar busca el origen otra vez.
- **LED:** fijo, lista; lento, trabajando; rápido, hay un aviso que se lee con `estado`.
- **Órdenes:** `origen`, `iniciar`, `pausa`, `parar`, `foto`, `estado`, `mover PLATO BRAZO`, `lente 100` a `lente 180`, `programa rapido`, `programa normal`, `programa detallado`, `modo web`, `modo control`, `mesa si`, `mesa no`.
- Al cambiar de agujeros en el brazo, escribe la distancia nueva con `lente`. Con 100 mm el brazo no baja de 10°.
- En `modo control` coloca el celular **de cabeza o acostado, nunca derecho**: este modo baja hasta 0° o 5° y el celular derecho golpearía la mesa. La webapp sí limita el brazo según la posición.

Con la webapp conectada, el botón corto pausa o sigue la captura de la webapp y el largo la para.
