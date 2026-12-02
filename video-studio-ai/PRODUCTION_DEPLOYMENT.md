# VIDEO STUDIO AI — reglas y estado del motor 2D

Este documento es el contrato técnico de la aplicación. No se modifica ninguna regla sin autorización expresa.

## 1. Alcance obligatorio

- La aplicación produce películas 2D programadas.
- No produce video 3D, fotorrealista neuronal ni video que requiera una GPU.
- No usa Wan, Kaggle, ComfyUI, trabajadores GPU ni servicios de generación neuronal de video.
- No activa proveedores de pago ni fallback facturable.
- El render se ejecuta en Chromium headless dentro de un trabajador remoto CPU-only, con codificación por software. Nunca se utiliza el equipo del usuario como fallback.
- Si se agota un cupo gratuito, falta un recurso o falla una validación, la producción se detiene con un error explícito.

El intérprete semántico usa un modelo de lenguaje de Workers AI para comprender el guion. Esto es análisis de texto, no generación neuronal de video. Se reserva un máximo preventivo de ocho interpretaciones por usuario y día. Workers AI está sujeto a la asignación global gratuita de la cuenta; no debe habilitarse un plan de pago para sortear límites.

## 2. Flujo único de producción

1. El usuario introduce el guion.
2. El intérprete semántico crea un plan versionado de escenas, tomas, personajes, acciones, diálogos y directrices de audio.
3. El planificador distribuye escenas y tomas en segmentos de 15 o 30 segundos.
4. Cada segmento queda asociado a una imagen maestra guardada en el proyecto.
5. El compositor carga el recurso por su ID y ruta persistente. No genera, sustituye, reinterpreta ni aplica paneo/zoom al fotograma durante la exportación.
6. Cuando el fotograma contiene personas detectables, MediaPipe Pose Landmarker trabaja localmente con delegado CPU. Sus máscaras se usan para extraer partes rígidas; OpenCV.js intenta reconstruir el fondo mediante inpainting clásico.
7. Los recortes rígidos se articulan por rotación en las articulaciones. No se deforma la malla corporal.
8. Las expresiones y visemas se componen sobre la cara; la secuencia de visemas se sincroniza aproximadamente con la duración del audio Speechify.
9. Speechify, la música original y los efectos contextuales se mezclan fuera de tiempo real.
10. Chromium remoto ejecuta Mediabunny y WebCodecs para producir MP4 H.264/AAC con preferencia por codificación por software.

## 3. Imágenes maestras

- La imagen asignada en el manifiesto es la única fuente visual de cada segmento.
- Se conserva el ID y la ruta de almacenamiento del recurso.
- La exportación no llama a FLUX ni a otro generador para reemplazar imágenes ya asignadas.
- Las máscaras y partes del personaje se derivan de los píxeles del fotograma maestro.
- Para animar una persona se limpia únicamente el área de la máscara con inpainting y se superponen recortes de la imagen original. El archivo maestro guardado no se modifica.
- El inpainting puede reconstruir imperfectamente objetos que estaban ocultos detrás del personaje. Si no se puede limpiar el fondo, el sistema conserva el fotograma original y no superpone un personaje duplicado.

## 4. Rigging y animación — alcance real

Implementación disponible en esta rama:
- MediaPipe Pose Landmarker, delegado CPU, para detectar articulaciones humanas.
- Segmentación de la persona y extracción de recortes rígidos de torso, cabeza, brazos y piernas.
- Rotación de extremidades alrededor de sus articulaciones; no se aplica deformación de malla al cuerpo.
- Expresiones faciales vectoriales y formas de boca.
- Visemas en español distribuidos dentro de la duración real del audio Speechify.

Limitaciones que deben mantenerse visibles:
- El rig automático actual está orientado a figuras humanas detectables. No es todavía un rig universal para animales, frutas, vehículos, plantas, herramientas u objetos.
- Los recortes rígidos pueden mostrar uniones imperfectas cuando una extremidad tapa zonas que no aparecen en la imagen original.
- La sincronización labial actual estima visemas a partir del texto y la duración del audio; no es alineación fonética palabra por palabra.
- La detección, segmentación e inpainting deben validarse con imágenes reales variadas antes de declarar calidad cinematográfica.
- Los objetos y vehículos no deben presentarse como animados si solo reciben movimiento de cámara o una traslación de imagen.

OpenToonz no se integra como motor de producción web: sus herramientas de rigging/Plastic requieren preparación de escenas y trabajo de rig manual; Plastic deforma mallas, contrario a la regla de articulaciones rígidas. WPS Office no es un motor de animación ni render de video.

## 5. Diálogos y audio

- Todas las voces del catálogo español de México que el usuario aprobó siguen disponibles globalmente.
- Las asignaciones de voces y los diálogos existentes se conservan.
- El intérprete semántico no debe reescribir, resumir, traducir ni corregir los diálogos.
- Speechify se mantiene dentro de su cuota gratuita; la aplicación se detiene en el tope preventivo de 450,000 caracteres mensuales.
- La música es instrumental original y solo se añade cuando el guion lo solicita.
- Los efectos son contextuales, no continuos ni idénticos en todas las escenas.
- Cada efecto se reproduce solo en el intervalo de la toma que lo solicita. Si no existe una grabación real licenciada para el efecto, el preflight detiene la producción antes de generar imágenes; no se inventa un pitido como sustituto.
- La mezcla debe preservar la inteligibilidad de las voces.

## 6. Renderizado

- Resolución de salida actual: 1280×720.
- Frecuencia: 24 fps.
- Codificación: MP4 H.264/AAC mediante Mediabunny y WebCodecs.
- Se solicita `hardwareAcceleration: "prefer-software"`; no se utiliza GPU como requisito.
- Audio: mezcla offline mono a 24 kHz.
- El render no espera el reloj real ni utiliza MediaRecorder.
- El trabajador remoto mantiene la mezcla de audio y el MP4 en memoria; películas largas pueden requerir varios GB de RAM. No se habilita producción de 20 minutos hasta medir memoria y velocidad reales.
- La velocidad real depende de CPU, memoria, navegador y disponibilidad de códecs. No se promete una duración de render hasta medirla en el equipo.

## 7. Infraestructura y cuotas\n\nEl runner 9apes de GitHub Actions es efímero y sirve para pruebas/validaciones; no debe confundirse con el trabajador HTTP permanente requerido por `CPU_RENDER_URL`. No se debe apuntar `CPU_RENDER_URL` a una ejecución de workflow que termina al completar el job.

- Cloudflare Pages/Workers Free.
- Supabase Free para usuarios, proyectos, manifiestos, imágenes y recursos.
- Workers AI solo dentro de la asignación gratuita de la cuenta.
- Speechify dentro del límite gratuito de la aplicación.
- MediaPipe Tasks Vision y OpenCV.js se descargan como bibliotecas de ejecución; el análisis de imagen ocurre en CPU dentro del trabajador remoto.
- El rig automático de esta versión detecta personas (hasta cuatro poses por imagen maestra). Animales, vehículos, frutas, plantas, robots y objetos usan rigs especializados con PNG transparente y `rigSpec`; no existe todavía un auto-rig universal para esas categorías.
- No hay fallback de pago.

## 8. Validación y estado de entrega

Las pruebas automatizadas comprueban contratos, estructura semántica, límites de cuota, conservación de recursos, lógica de rig, visemas y sintaxis. No prueban por sí solas calidad de animación ni velocidad real.

Antes de fusionar o desplegar a producción se requiere:
1. ejecutar el flujo autenticado con un guion real;
2. producir un MP4 de prueba desde imágenes maestras guardadas;
3. comprobar articulaciones, expresiones y sincronización labial en reproducción;
4. escuchar diálogos, música y efectos;
5. comprobar descarga, persistencia y borrado;
6. medir velocidad y memoria en el equipo.

**Estado de esta rama:** el cliente remoto, el trabajador Playwright y la persistencia de MP4 están implementados en el código. Falta ejecutar el runner 9apes, desplegar el servicio HTTP persistente, aplicar la migración de biblioteca y completar una producción autenticada de extremo a extremo. Esta rama no se ha fusionado en `main` ni desplegado a producción.

## Rigs especializados no humanos (CPU)

El motor admite referencias transparentes derivadas de la imagen maestra con una propiedad `rigSpec`. No se debe adjuntar una imagen distinta ni generar un fotograma alternativo. Los puntos y pivotes usan coordenadas normalizadas de 0 a 1 respecto del PNG transparente.

Ejemplo de vehículo:

```json
{
  "character": "Auto rojo",
  "url": "URL_DE_LA_CAPA_TRANSPARENTE_DERIVADA_DEL_MAESTRO",
  "rigSpec": {
    "kind": "vehicle",
    "pivot": { "x": 0.5, "y": 0.55 },
    "parts": [
      {
        "name": "body",
        "pivot": { "x": 0.5, "y": 0.55 },
        "points": [
          { "x": 0.08, "y": 0.35 },
          { "x": 0.28, "y": 0.18 },
          { "x": 0.72, "y": 0.18 },
          { "x": 0.94, "y": 0.42 },
          { "x": 0.9, "y": 0.72 },
          { "x": 0.1, "y": 0.72 }
        ]
      }
    ],
    "wheels": [
      { "center": { "x": 0.25, "y": 0.76 }, "radius": 0.1 },
      { "center": { "x": 0.76, "y": 0.76 }, "radius": 0.1 }
    ]
  }
}
```

Clases admitidas: `animal`, `vehicle`, `object`, `fruit`, `plant`, `robot`, `creature`. Para animales se definen polígonos separados para torso, patas, cola, alas o aletas; para frutas/objetos parlantes se puede añadir `face` con `leftEye`, `rightEye`, `mouthLeft`, `mouthRight`, `mouthTop` y `mouthBottom`. Los nombres de piezas como `leg`, `paw`, `front`, `rear`, `tail`, `fin` o `wing` habilitan el ciclo de movimiento correspondiente; las piezas `wheel0`, `wheel1`, etc. giran cuando la acción indica avance o conducción.

**Límite vigente:** el motor no deduce automáticamente todos estos polígonos desde una imagen maestra opaca. La capa transparente y su ficha geométrica deben estar preparadas; la segmentación/detección automática universal sigue pendiente. Si falta un rig o una cara necesaria para diálogo, el preflight bloquea la exportación. Esta base configurable no sustituye la validación visual de un MP4 real.
