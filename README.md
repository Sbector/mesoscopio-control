# Control del mesoscopio

Programa y webapp para capturar objetos por fotogrametría con polarización cruzada. El aparato gira el objeto y mueve el celular hasta 90° (el mínimo, de 0° a 13°, depende de la distancia y de la posición del celular); la webapp toma las fotos.

| Carpeta | Qué hay |
| --- | --- |
| `docs/` | Webapp. Usa Bluetooth y cámara desde Chrome para Android |
| `firmware_base/` | Programa del ESP32 para Arduino IDE. Instrucciones en su `LEEME.md` |
| `hardware/` | Conexiones y cambios mecánicos |
| `pruebas/` | Pruebas de la webapp |

## Estado

Primera versión. Probada en simulación, sin el aparato real.

## Pruebas

```sh
npm test
g++ -std=c++17 firmware_base/pruebas/prueba.cpp -o /tmp/prueba && /tmp/prueba
```

Para ver la webapp en una computadora: `python3 -m http.server -d docs` y abre `http://localhost:8000`. "Probar sin el aparato" simula la base.

## Qué guarda

Una carpeta por sesión con las fotos JPEG y un `sesion.json`: ángulos del plato y del brazo, distancia del lente, ajustes de cámara y brillo, nitidez y tono de cada foto.
