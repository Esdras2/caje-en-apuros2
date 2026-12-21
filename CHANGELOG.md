# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [SemVer](https://semver.org/lang/es/).

## [0.8.0] — 2026-12-20

### Añadido
- Capa en línea opcional: cuentas con apodo y PIN, sesión de 90 días, Top global, Top semanal y reto semanal con semilla fija.
- Envíos pendientes cuando no hay red.
- API en `/api` para Vercel, esquema de Postgres y servidor local (`npm run dev`).
- Pruebas de la API y de la capa en línea (casos de éxito y de error).
- Licencia MIT.

Reglas y balance sin cambios (`ruleset` `r1`).

## [0.7.0] — 2026-12-20

### Añadido
- Mapa de niveles con estrellas, mejor puntaje por nivel y modo práctica.
- Estrellas: ★ ganar · ★★ promedio por taza ≥ 750 · ★★★ ≥ 850 sin derrames.
- Checkpoints en los niveles 1 y 4.
- Guardado local versionado (`cea_v1`); la partida continúa tras recargar y el récord de v0.6 se migra.
- Respaldo: exportar e importar JSON (se combina con el progreso actual).
- «+N vs tu mejor» en el resultado; el sonido queda recordado.
- Registro de desarrollo con `ruleset`, `mode` y `stars`.

### Cambiado
- Perder ya no vuelve siempre al nivel 1: vuelve al último checkpoint con los puntos que tenías al llegar.
- «Cómo se juega» pasa a su propia pantalla (se abre la primera vez).
- Con `?level`, `?seed` o `?debug` no se guarda progreso.

El balance de niveles y puntuación no cambia (`ruleset` `r1`).

## [0.6.3] — 2026-12-20

Primera versión publicada en el repositorio.

### Incluye
- 5 niveles con dificultad creciente (cafés requeridos, tazas en paralelo, ventana de rebose).
- Bebidas: Espresso, Latte y Moka con pedidos en papelitos ilustrados.
- Mecánica HACER → ¡YA! con puntuación por precisión, racha y bono de tiempo.
- Interfaz táctil en SVG, sonido sintetizado y vibración.
- Controles de teclado, pausa automática al perder foco.
- Récord guardado en `localStorage`.
- Modo desarrollo (`?dev`) con registro JSON de partidas y panel `?debug`.
