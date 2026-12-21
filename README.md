# ☕ Café en Apuros

Minijuego casual de cafetería para móvil y escritorio. Prepara pedidos con los ingredientes correctos, llena varias tazas a la vez y **detén el café justo en la línea punteada** para ganar más puntos. Si te pasas, la taza rebosa.

> Versión actual: **0.8.0** · El juego es un solo archivo HTML, sin build y funciona offline. Las cuentas y el ranking en línea son opcionales.

## Jugar

- **Local:** abre `index.html` en cualquier navegador moderno.
- **GitHub Pages:** *Settings → Pages → Deploy from branch → `main` / root*.
- **Móvil:** pensado para vertical (ancho máx. 480 px), con vibración y sonido.

## En línea (opcional)

- **Cuenta:** apodo + color + PIN de 4 dígitos + código de invitación. El PIN es identidad, no seguridad fuerte.
- **Top global:** suma de tu mejor puntaje en cada nivel (solo niveles ganados). **Top semanal:** reto con la misma semilla para todos (niveles 3, 4 o 5 según la semana, lunes a domingo, hora de Mazatlán); cuenta tu mejor intento, también si pierdes.
- Sin red, los puntajes quedan pendientes y se envían después.
- Solo aparece si el juego se sirve desde un servidor con la API (no en `file://` ni en GitHub Pages). Para apagarlo: `const ONLINE = false` en [index.html](index.html).

### Probar en local

```powershell
npm ci
npm run dev     # http://localhost:3000 · código de invitación: cafe-local
```

Usa una base en memoria: no necesita Neon ni secretos, y los datos se borran al cerrar.

## Desplegar en Vercel

El juego funciona sin esto; es solo para las cuentas y el ranking en línea.

1. En Vercel: **Add New → Project** e importa este repositorio.
2. **Framework Preset: Other**. Deja vacíos *Build Command* y *Output Directory*.
3. En el proyecto: **Storage → Create Database → Neon** (Marketplace) y conéctala al proyecto. Vercel crea `DATABASE_URL` sola.
4. En **Settings → Environment Variables** añade:
   - `INVITE_CODE`: código que compartes con tus amigos. Que sea largo, no una palabra corta.
   - `TOKEN_SECRET`: texto aleatorio de 32 caracteres o más. En PowerShell:
     `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`
   - `ADMIN_USER`: reservada para más adelante (hoy no se usa).
5. Crea las tablas **una vez**, de cualquiera de estas formas:
   - Pega [db/schema.sql](db/schema.sql) en el *SQL Editor* de Neon y ejecútalo, o
   - en PowerShell, desde la carpeta del repo:
     ```powershell
     npm ci
     $env:DATABASE_URL = "pega-aquí-la-cadena-de-Neon"
     npm run migrate
     Remove-Item Env:DATABASE_URL
     ```
6. **Redeploy** para que las variables entren en vigor.
7. Comprueba: `https://TU-PROYECTO.vercel.app/api/week` debe responder JSON y el juego debe mostrar **🏆 Ranking en línea**.

Las ramas distintas de `main` generan despliegues de *Preview*: decide en cada variable si aplica a Preview (y, si quieres, usa otra base para pruebas).

## Cómo se juega

1. Mira los **papelitos** de arriba: muestran con dibujos qué lleva cada pedido.
2. Toca los **frascos** (Granos, Leche, Chocolate) para llenar una taza con la misma receta.
3. Pulsa el botón azul **HACER**: la taza empieza a llenarse.
4. Cuando el botón se ponga verde **¡YA!**, púlsalo para detener y entregar. Cuanto más cerca de la línea punteada, más puntos.
5. Si no lo detienes a tiempo, la taza **rebosa** (botón rojo **TIRAR**) y el pedido queda libre otra vez.

| Bebida | Receta |
|---|---|
| Espresso | 2 granos |
| Latte | 1 grano + 2 leche |
| Moka | 1 grano + 1 leche + 1 chocolate |

Entrega todos los cafés del nivel antes de que se acabe el tiempo (2:00). Hay **5 niveles** con más pedidos, más tazas en paralelo y menos margen para detener. Si pierdes, vuelves al último **checkpoint** (nivel 1 o 4) con los puntos que tenías al llegar.

### Estrellas, práctica y guardado

- ★ ganar · ★★ promedio por taza ≥ 750 · ★★★ promedio ≥ 850 y ningún derrame.
- En el mapa puedes **practicar** cualquier nivel desbloqueado sin mover tu partida; sí cuenta para tus estrellas y tu mejor puntaje del nivel.
- El progreso se guarda en el navegador. En **Respaldo** puedes exportarlo a un archivo e importarlo en otro dispositivo.

### Puntuación

- Hasta **1000 pts por taza**, decrece linealmente con el error respecto a la línea ideal.
- **Racha:** entregas con error ≤ 0.35 s seguidas dan +25 pts por cada una desde la 2.ª (tope: 8 × 25).
- **Bono de tiempo:** 20 pts por segundo restante al completar el nivel.

### Controles de teclado

| Tecla | Acción |
|---|---|
| `1` `2` `3` | Añadir Granos / Leche / Chocolate |
| `←` `→` | Elegir taza |
| `Espacio` / `Enter` | HACER / ¡YA! / TIRAR en la taza elegida |
| `T` / `Retroceso` | Tirar taza |
| `P` / `Esc` | Pausa |

## Parámetros de URL

| Parámetro | Efecto |
|---|---|
| `?level=N` | Empieza en el nivel N (1–5); no guarda progreso |
| `?seed=N` | Semilla fija para pedidos reproducibles; no guarda progreso |
| `?dev` | Activa modo desarrollo (registro de partidas, JSON exportable) |
| `?debug` | Panel para cambiar nivel, `tFill` y tiempo; no guarda progreso |

## Estructura

```
index.html          Juego completo (HTML + CSS + JS)
api/                Funciones de Vercel (lógica en api/_lib/)
db/schema.sql       Tablas de Postgres
scripts/            Servidor local y migración
docs/ESPECIFICACIONES.md   Especificación técnica y de diseño
tests/              Pruebas del Core, progreso, API y capa en línea
CHANGELOG.md        Historial de versiones
CONTRIBUTING.md     Guía para contribuir
```

El código está separado dentro del archivo: el bloque `//#CORE-START … //#CORE-END` es la **lógica pura** (sin DOM, determinista con semilla) y el resto es interfaz, audio y registro.

## Pruebas

```
npm ci
npm test
```

Requiere Node 22+. Extrae los bloques `CORE` y `ONLINE` de `index.html` y los prueba sin navegador. La API se prueba contra Postgres en memoria (PGlite), sin red ni secretos. Hay casos de éxito y de error.

## Licencia

[MIT](LICENSE).
