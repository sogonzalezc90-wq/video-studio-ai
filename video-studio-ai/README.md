# VIDEO STUDIO AI

Estudio audiovisual privado en Cloudflare Pages y Supabase. Esta rama reconstruye la aplicación como un motor de producción 2D en CPU remoto, sin GPU ni generación neuronal de video.

## Flujo

- Guion → intérprete semántico de Workers AI → escenas/tomas/acciones/diálogos estructurados.
- Plan de producción → segmentos de 15/30 segundos → fotogramas maestros guardados en Supabase.
- Fotograma maestro → segmentación humana CPU → recortes rígidos → articulaciones y expresiones.
- Speechify aprobado + música original + efectos contextuales.
- Composición offline → MP4 H.264/AAC con Mediabunny y WebCodecs por software.

## Reglas

- No Wan, Kaggle, ComfyUI, GPU de nube ni motores de generación de video neuronal.
- No servicios de pago ni fallback facturable.
- Las imágenes maestras asignadas son las fuentes visuales; el render no las sustituye.
- Los diálogos aprobados y las voces Speechify no se modifican.
- Si se agota un cupo gratuito o falla una validación, la producción se detiene.

## Módulos principales

- `public/semantic-interpreter.js`: solicita y valida el plan semántico.
- `functions/api/jobs.js`: autenticación, cuota gratuita, intérprete, imágenes y Speechify; rechaza trabajos antiguos de video neuronal.
- `public/scene-engine.js`: planificación temporal y diseño sonoro.
- `public/production-engine.js`: manifiestos, continuidad, asignación de voces y recursos.
- `public/pose-rig-engine.js`: MediaPipe CPU, extracción de partes rígidas, expresiones y visemas.
- `public/motion-engine.js`: compositor que conserva el fotograma maestro.
- `public/film-renderer.js`: mezcla offline y exportación MP4 mediante Mediabunny/WebCodecs en Chromium remoto por CPU.
- `public/natural-audio.js`: biblioteca de grabaciones ambientales con validación previa de disponibilidad y decodificación.

## Preparación de infraestructura

- Antes de producir, la interfaz comprueba que el trabajador CPU remoto responda y anuncie compatibilidad de hasta 20 minutos y 80 segmentos.
- El límite de 20 minutos/80 segmentos es configuración, no benchmark. El smoke test actual valida 15 segundos, un segmento y audio real; todavía no valida diálogos Speechify ni movimiento de rigs.
- Antes de generar imágenes, valida que los archivos de audio solicitados existan y puedan decodificarse.
- Los efectos se programan dentro del intervalo exacto de la toma que los solicita, no durante todo el segmento.
- Si un efecto solicitado no tiene una grabación real licenciada en la biblioteca, la producción se detiene antes de generar imágenes; no se sustituye por pitidos ni ruido sintético.
- Los MP4 terminados se registran en `project_assets` con `storage_bucket='video-renders'` para que aparezcan en la biblioteca y se eliminen junto con el proyecto.
- El rig automático actual es humano; las categorías no humanas necesitan un rig especializado. La exportación se detiene si no hay rig para evitar videos estáticos.
- Para bases Supabase existentes, aplicar `supabase/migrations/202612020001_register_cpu_video_assets.sql` antes de habilitar la producción remota.
- 9apes ofrece runners temporales para GitHub Actions; no es por sí mismo un servidor HTTP persistente para `cpu-render-worker`. La interfaz bloquea la producción si el trabajador permanente no está conectado.

## Limitaciones actuales

El rig automático está orientado a personas detectables; no existe todavía rig universal para animales, vehículos y objetos. La sincronización labial es una aproximación basada en texto y duración de voz, no alineación fonética exacta. El inpainting puede reconstruir imperfectamente fondos ocultos. La velocidad de render no se considera validada hasta medirla en el navegador y equipo de destino.

## Desarrollo y validación

La rama de desarrollo es `motion-preview-pilot`. Los cambios no deben fusionarse en `main` ni desplegarse a producción hasta superar las pruebas automatizadas y una producción audiovisual real de extremo a extremo.
