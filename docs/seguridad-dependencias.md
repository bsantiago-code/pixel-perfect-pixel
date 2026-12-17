# Seguridad de dependencias

Estado al 17-dic-2026: `npm audit` → **0 avisos** (antes 23: 4 críticos, 6 altos, 13 moderados).

## Qué se hizo

| Paquete | Antes → Ahora | Aviso que cerraba |
|---|---|---|
| `@tanstack/react-start` | 1.167.50 → **1.168.61** | XSS reflejado sin sesión en respuestas de server functions (crítico) y deserialización de server functions. Arrastra `start-server-core`, `start-plugin-core`, `router-generator`, `cheerio`, `css-*` y la copia anidada de `zod` 3.x |
| `@tanstack/react-router` / `router-plugin` | 1.168.25 / 1.167.28 → **1.170.42 / 1.168.43** | Versiones que exige `react-start@1.168.61` (se mantienen fijadas, sin `^`) |
| `vite` | 7.3.7 → **7.3.8** | RCE del servidor de desarrollo expuesto a la red |
| `fast-xml-parser` | 5.12.0 → **5.12.1** | ReDoS cuadrático (el portal parsea CFDI subidos por usuarios) |
| `xlsx` | 0.18.5 (npm) → **0.20.3** (`vendor/xlsx-0.20.3.tgz`) | Prototype pollution y ReDoS de SheetJS; no hay arreglo en npm |
| `cross-spawn`, `minimatch`, `@typescript-eslint/*` | `npm audit fix` | Solo herramientas de desarrollo |

## Por qué TanStack Start se queda en 1.168.x
Desde 1.169 `@tanstack/react-start` exige `vite >= 8` (además `@vitejs/plugin-react` 6 y otras piezas). La línea 1.168.61 ya incluye las correcciones y es compatible con Vite 7, así que no hace falta una migración mayor. Cuando se migre a Vite 8, subir también TanStack Start.

## Por qué `xlsx` viene de `vendor/`
SheetJS dejó de publicar en npm: las versiones corregidas solo están en su CDN (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`). Para que `npm install` en los servidores internos no dependa de salir a internet ni de que el CDN conserve el archivo, el tarball oficial está versionado en el repositorio y `package.json` apunta a `file:vendor/xlsx-0.20.3.tgz`. La API que usa el portal (`read`, `write`/`writeFile`, `utils.*`) es la misma que en 0.18.5. Para actualizarlo: descargar la nueva versión del CDN a `vendor/`, cambiar la ruta en `package.json` y ejecutar `npm install`.

## Cómo revisar de nuevo
`npm audit` (debe salir en 0). Si aparece un aviso sin arreglo, anotarlo aquí con su alcance real (qué parte del portal lo ejecuta y si recibe entrada de usuarios).
