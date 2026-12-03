# VIDEO STUDIO AI

El código activo de la aplicación está en la carpeta video-studio-ai/. El proyecto se está reconstruyendo como un estudio de producción audiovisual 2D con render remoto por CPU.

## Arquitectura objetivo

- Interpretación semántica de guiones con Workers AI dentro de la asignación gratuita.
- Imágenes maestras persistidas en Supabase y reutilizadas como fuente visual de cada segmento.
- Rigging humano por pose/segmentación CPU, recortes rígidos y expresiones faciales.
- Speechify con voces y diálogos aprobados.
- Música instrumental original y efectos contextuales.
- Composición en Chromium remoto y exportación MP4 mediante Mediabunny y WebCodecs con codificación por software.

## Restricciones

No se utilizan Wan, Kaggle, ComfyUI, GPU en la nube ni generación neuronal de video. No se habilitan servicios de pago ni fallback facturable.

## Estado

El desarrollo se realiza en la rama motion-preview-pilot. La rama main y el despliegue de producción no se actualizan hasta superar pruebas automatizadas y una producción audiovisual real de extremo a extremo.

Consulta README de la aplicación y estado técnico de producción en la carpeta video-studio-ai/.
