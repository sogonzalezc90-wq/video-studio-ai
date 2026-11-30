# Reglas definitivas de producción 2D — VIDEO STUDIO AI

Este documento define el alcance obligatorio para todas las producciones futuras. No se debe cambiar ninguna regla sin autorización explícita del propietario del proyecto.

## 1. Arquitectura de producción

- El único motor de producción audiovisual será el compositor de animación 2D programado.
- No se producirán videos 3D, fotorrealistas ni videos de ningún estilo que requieran GPU.
- No se utilizarán motores neuronales de generación de video, Wan 2.2, Kaggle ni GPU alquilada.
- La API rechaza la creación de nuevos trabajos de video neuronales/GPU.
- La exportación se procesa localmente en el navegador con WebCodecs en modo de codificación por software y Mediabunny para empaquetar MP4. No se utiliza FFmpeg WASM en la ruta principal de exportación.
- No se añadirá ningún proveedor de pago ni fallback facturable.

## 2. Imágenes maestras: fuente visual obligatoria

- Las imágenes generadas y guardadas desde VIDEO STUDIO AI son las fuentes visuales que se utilizan en la producción 2D.
- El renderizador debe usar el recurso de imagen maestra guardado en el manifiesto del segmento.
- No puede sustituir la imagen maestra por un clip de video ni por otra imagen generada durante el render.
- Los recortes, máscaras y capas animables, cuando estén disponibles, deben derivarse de las imágenes originales y conservar la identidad visual.
- Los fotogramas faltantes se generan desde la propia página, se guardan en el proyecto y luego se usan como sus imágenes maestras.
- Se conservan los identificadores y rutas de almacenamiento para poder reanudar sin regenerar recursos ya guardados.

## 3. Interpretación universal del guion

El sistema debe interpretar cualquier historia y automatizar escenas, tomas, personajes, escenarios, acciones, diálogos, movimientos y diseño sonoro. No se permiten excepciones codificadas para un guion concreto.

Debe admitir personas, animales, frutas y alimentos parlantes, vehículos, árboles y plantas, utensilios, herramientas, objetos, robots, criaturas fantásticas y combinaciones de ellos.

## 4. Animación 2D

El objetivo funcional es movimiento de personajes y objetos, no solo movimiento de cámara:
- expresiones faciales, ojos y boca;
- sincronización labial con el diálogo;
- cabeza, brazos, manos, piernas y cuerpo;
- caminar, correr, saltar, bailar y gesticular;
- movimiento de vehículos, ruedas y objetos;
- interacción y continuidad entre personajes y tomas.

Se podrán usar capas, recortes, máscaras, esqueletos 2D, articulaciones, deformaciones y ciclos de animación. No se debe presentar un paneo/zoom de una imagen fija como animación corporal natural.

**Estado real de implementación en `motion-preview-pilot`:** existe una primera ruta de extracción y rigging automático para personas humanas visibles en la imagen maestra. Detecta articulaciones de hombros, codos, muñecas, caderas, rodillas y tobillos; crea sprites rígidos para extremidades; y dibuja ojos, cejas, boca y visemas sincronizados con el audio de diálogo. Las expresiones son básicas y derivadas del tono semántico. No es todavía un rig universal: MediaPipe Pose no articula automáticamente frutas, vehículos, plantas, herramientas, animales cuadrúpedos ni objetos. Esas clases siguen necesitando rigs especializados. La calidad visual del recorte/inpainting, las articulaciones y la continuidad deben validarse con videos reales; las pruebas de código no certifican naturalidad.

## 5. Voces y diálogos

- Todas las voces del catálogo español de México que el usuario escuchó y aprobó se consideran aprobadas globalmente.
- La aprobación no depende de los personajes de una producción anterior.
- Los personajes nuevos deben recibir automáticamente una voz del catálogo aprobado.
- La selección debe ser estable durante toda la historia y conservar las asignaciones existentes.
- Se mantiene Speechify dentro de la cuota gratuita.
- Los diálogos se generan libremente según el guion actual; pueden tratar cualquier tema y no quedan congelados a historias anteriores.
- Las voces no deben taparse ni distorsionarse en la mezcla.

## 6. Música y efectos

- Música instrumental original, sin derechos de terceros, solo cuando corresponda.
- Efectos ambientales contextuales según cada escena.
- Las indicaciones entre paréntesis del guion definen música y sonidos solicitados.
- No reproducir efectos de forma continua ni en escenas donde no correspondan.
- Mantener los diálogos claros y al frente de la mezcla.

## 7. Duración y exportación

- Duración: de 15 segundos a 20 minutos.
- Segmentos: 15 o 30 segundos.
- Máximo contemplado: 80 segmentos.
- Montaje automático y salida MP4.
- Verificar duración, continuidad, audio y reproducción antes de entregar.

## 8. Infraestructura gratuita

- Cloudflare Pages y Workers Free.
- Supabase Free para proyectos, imágenes, recursos y resultados.
- Speechify dentro de la cuota gratuita.
- WebCodecs + Mediabunny y el compositor 2D local; la codificación usa software cuando el navegador lo permite.
- Sin GPU, servicios de pago ni fallback facturable.
- Respetar cuotas gratuitas y detenerse de forma clara cuando se agoten.

## 9. Almacenamiento

Guardar proyectos, imágenes originales, recursos animables y videos terminados. Permitir reproducir, descargar y eliminar videos y proyectos con sus recursos asociados para administrar el espacio gratuito.

## 10. Validación y despliegue

- Desarrollar en la rama `motion-preview-pilot`.
- No modificar `main` ni desplegar a producción sin aprobación explícita.
- Ejecutar pruebas automatizadas de sintaxis, contratos, identidad del fotograma maestro y render/audio.
- Después producir videos reales de distintas historias: personas/vehículos, frutas, animales, plantas, utensilios y elencos mixtos.
- Verificar que se usan las mismas imágenes maestras de la página, voces automáticas, diálogos, movimiento real, música, efectos, MP4, descarga y reproducción.
- Los tests de código no sustituyen las pruebas audiovisuales reales. La rama de pruebas aún no tiene una producción MP4 real reproducida y revisada en navegador.
- Si una función está incompleta o no se puede conseguir sin romper estas reglas, documentar la limitación y pedir autorización antes de cambiar el alcance.

## 11. Componentes activos y responsabilidades

- `semantic-interpreter.js`: solicita la interpretación semántica al modelo gratuito de Workers AI y normaliza el resultado a un esquema versionado. Si el servicio o la cuota no están disponibles, falla de forma cerrada; no vuelve al analizador por reglas.
- `scene-engine.js`: convierte el grafo semántico de escenas/tomas en segmentos, conserva acciones y diálogos, y prepara prompts y diseño sonoro. Sus reglas de clasificación son auxiliares; no son el intérprete principal.
- `production-engine.js`: crea y valida el manifiesto, conserva continuidad, referencias, imágenes maestras y asignaciones de voz.
- `pose-rig-engine.js`: detecta pose y rostro humano en CPU, deriva recortes rígidos y calcula visemas/expresiones básicas. No modifica el texto de los diálogos aprobados.
- `motion-engine.js`: compone el fotograma maestro asignado y las capas rígidas derivadas de él. No genera una imagen alternativa.
- `film-renderer.js`: prepara el audio fuera de tiempo real, dibuja los fotogramas y codifica MP4 con WebCodecs/Mediabunny.
- `functions/api/jobs.js`: conserva las rutas de imágenes y Speechify, interpretación semántica y diagnóstico; rechaza la antigua creación de trabajos de video GPU/neuronales.

## 12. Decisiones de renderizado

OpenToonz es una aplicación de animación y composición de escritorio con render directo y por lotes. Es útil como herramienta externa de autoría, pero no se integra como motor ejecutable dentro de Cloudflare Pages ni sustituye al renderizador local del navegador. WPS Office es una suite de documentos, hojas de cálculo, presentaciones y PDF; no es un motor de animación o renderizado audiovisual. Para la aplicación web se mantiene WebCodecs + Mediabunny: WebCodecs codifica audio/video y Mediabunny empaqueta las pistas en MP4. La velocidad real depende del navegador, CPU, códec disponible, resolución y número de capas; todavía no se ha medido con una producción completa de 20 minutos.
