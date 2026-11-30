# Arquitectura del motor 2D de VIDEO STUDIO AI

## Decisión

La producción usa animación 2D programada en navegador. No usa generadores neuronales de video, Wan, ComfyUI, Kaggle ni GPU.

## Subsistemas

1. **Intérprete semántico:** Gemma 4 en Workers AI convierte el guion en un grafo de escenas, tomas, personajes, acciones y diálogos. Se limita a ocho interpretaciones diarias por usuario y falla cerrado si el cupo gratuito no está disponible.
2. **Planificador:** transforma el grafo semántico en segmentos temporales y conserva relaciones de continuidad.
3. **Registro de fotogramas maestros:** cada segmento mantiene el ID y storagePath de la imagen que se guardó en VIDEO STUDIO AI. El compositor no genera ni sustituye imágenes.
4. **Segmentación humana CPU:** MediaPipe Pose Landmarker obtiene articulaciones y máscaras. OpenCV.js realiza inpainting clásico en el área ocupada por las personas.
5. **Rig rígido:** recortes de torso, cabeza y extremidades se rotan alrededor de pivotes. No se aplica deformación de malla al cuerpo. El rostro recibe expresiones vectoriales y visemas aproximados.
6. **Audio:** Speechify mantiene los diálogos y voces aprobados; el motor añade música original y efectos ambientales según las indicaciones de cada escena.
7. **Compositor y exportador:** OfflineAudioContext mezcla audio; Mediabunny + WebCodecs codifican MP4 H.264/AAC con preferencia por software.

## Integridad visual

El archivo maestro original se conserva en Supabase y no se sobrescribe. Las capas se derivan de sus píxeles. Para animar a una persona se crea una copia de fondo mediante inpainting dentro de su máscara y se superponen los recortes rígidos obtenidos de la imagen original. Fuera de las áreas procesadas, el contenido visual proviene del mismo fotograma maestro.

## Por qué no OpenToonz o WPS

OpenToonz es una aplicación de animación de escritorio con herramientas de rigging y deformación que requieren preparación de assets y rig. No ofrece por sí sola segmentación automática universal de cualquier imagen ni una API integrada para el flujo de navegador de esta aplicación. WPS es una suite ofimática, no un motor de animación o codificación audiovisual. La aplicación usa MediaPipe CPU, OpenCV.js y un rig Canvas 2D propio.

## Límites

- La detección automática actual cubre personas que el modelo de pose puede reconocer; no riggea automáticamente animales, frutas, vehículos o herramientas.
- Las uniones de recortes pueden mostrar huecos cuando el movimiento revela partes ocultas.
- Los visemas se aproximan con la transcripción y duración de Speechify; no son alineación fonética exacta.
- El inpainting puede no reconstruir fielmente objetos ocultos detrás de una persona.
- La codificación WebCodecs por software puede ser más rápida que el render en tiempo real, pero el rendimiento real debe medirse en el equipo destino.
