# Seguridad de secretos

## Dónde viven los secretos
| Secreto | Dónde | Nunca en |
|---|---|---|
| `DB_PASSWORD`, `APP_SECRET`, `SAP_USUARIO/PASSWORD`, `AWS_*`, `SMTP_PASSWORD` (solo para el script) | `.env.local` del servidor/equipo (ignorado por git con `*.local`) | git, la base de datos, el navegador |
| Contraseña SMTP guardada | Base de datos **cifrada** (AES-256-GCM con `APP_SECRET`) | texto claro |
| Contraseñas de usuarios | Base de datos, hash scrypt | texto claro |

`.env.example` solo lleva las claves **vacías**. Las cuentas demo (`db/schema.sql`, `PROJECT_CONTEXT.md`) son datos de prueba y no deben existir en producción; el login las muestra solo en desarrollo o con `VITE_MOSTRAR_DEMO=true` al compilar (QAS).

## Cómo repetir el escaneo (gitleaks)
1. Descarga el binario de https://github.com/gitleaks/gitleaks/releases (Windows x64) a una carpeta **fuera** del repo y verifica su SHA-256 contra `checksums.txt` de la misma release.
2. Historial completo (todas las ramas): `gitleaks git . -c .gitleaks.toml --log-opts="--all" --redact`
3. Archivos actuales: `gitleaks dir . -c .gitleaks.toml --redact`. Es normal que marque **solo** `.env.local` (existe en tu equipo, está ignorado por git y nunca se ha commiteado); cualquier otro archivo es un hallazgo real.
4. Antes de un commit: `gitleaks git . -c .gitleaks.toml --staged --redact` (puede automatizarse como pre-commit o en CI).

## Si aparece un secreto vigente
1. **Rotarlo** en el sistema de origen (es lo que lo invalida; reescribir el historial no basta si ya estuvo publicado):
   - SAP: pedir a Basis/SAP que cambie la contraseña del usuario de interfaz y actualizar `SAP_PASSWORD` en el `.env` de cada servidor.
   - AWS S3: crear una llave nueva en IAM, actualizar `AWS_ACCESS_KEY_ID/SECRET_ACCESS_KEY` y desactivar la anterior.
   - SMTP (Gmail): generar otra contraseña de aplicación y capturarla en Configuración (o `npm run smtp:configurar`).
   - MySQL: `ALTER USER … IDENTIFIED BY …` y actualizar `DB_PASSWORD`.
   - `APP_SECRET`: generar uno nuevo; la contraseña SMTP guardada deberá capturarse de nuevo.
2. Quitar el valor del código actual (y usar variables de entorno).
3. Solo si el repositorio es público o el secreto no se puede rotar, evaluar reescribir el historial (`git filter-repo` + force-push) coordinando con todo el equipo.

Último escaneo: ver `docs/reporte-secretos-2026-12-17.md`.
