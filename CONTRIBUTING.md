# Contribuir

## Principios
- El juego es un solo archivo (`index.html`), sin dependencias ni build. Lo del servidor vive en `api/`.
- Lo en línea es opcional: nunca debe bloquear una partida ni ser necesario para jugar.
- La lógica va en el bloque `//#CORE-START … //#CORE-END`: **sin DOM**, determinista con semilla.
- La UI solo consume eventos del Core; no modifica `state` directamente.

## Flujo
1. Crea una rama: `git checkout -b feat/mi-cambio`.
2. Prueba en móvil (o emulación) y escritorio; usa `?dev` y `?seed=N` para reproducir.
3. Sube `VERSION` en `index.html` y anota el cambio en `CHANGELOG.md`.
4. Abre un Pull Request describiendo qué cambia y cómo probarlo.

## Mensajes de commit
Estilo Conventional Commits: `feat:`, `fix:`, `balance:`, `docs:`, `refactor:`, `chore:`.

## Balance
Los valores de `CONFIG.levels` y `CONFIG.scoring` están por calibrar. Si cambias niveles o puntuación, sube `CONFIG.ruleset` (una prueba lo exige). Adjunta el JSON de `?dev` (botón *Copiar JSON*) al proponer cambios.
