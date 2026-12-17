# Reporte de búsqueda de secretos — 17-dic-2026

**Herramienta:** gitleaks 8.30.1 (binario oficial, checksum SHA-256 verificado), con las reglas por omisión más la regla `env-secreto` de `.gitleaks.toml`. Valores siempre redactados (`--redact`).

## Alcance
- **Historial de git:** todas las ramas y remotos (`--log-opts="--all"`): 106 commits y ~3.7 MB analizados.
- **Archivos actuales** del repositorio, incluido el ignorado `.env.local` (sin `node_modules`, `.output`, `vendor/`, `package-lock.json`).
- **Cruce por valor** de cada secreto de `.env.local` (`DB_PASSWORD`, `APP_SECRET`, `SAP_PASSWORD`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) contra todo el historial (`git log --all -S`) y los archivos actuales.
- Patrones de llaves conocidos (AWS `AKIA…`, GitHub, Slack, llaves privadas, Anthropic, Google) en todo el historial.

## Resultados
| Revisión | Hallazgos |
|---|---|
| Historial completo (gitleaks) | **0** |
| Archivos actuales del repositorio | **0** |
| `.env.local` | 8 coincidencias esperadas: es el archivo local de configuración, ignorado por git (`*.local`) y **nunca commiteado** (en el historial solo existe `.env.example`, con las claves vacías) |
| Cruce por valor de secretos de `.env.local` en historial y archivos | `DB_PASSWORD`, `APP_SECRET`, `AWS_*`: **0**. `SAP_PASSWORD`: coincide con una palabra común en español (falso positivo; gitleaks no detecta ningún secreto asociado) |
| Patrones de llaves conocidos | **0** |

## Conclusión
No hay secretos vigentes en el historial ni en los archivos versionados; **no hace falta rotar ninguna llave por este motivo**. Observaciones:
1. Las cuentas demo y sus contraseñas están documentadas en `PROJECT_CONTEXT.md` y se mostraban en el login: ahora solo aparecen en desarrollo o en builds con `VITE_MOSTRAR_DEMO=true` (comprobado: el build de producción no las contiene). El seed demo (`db:setup`) no debe cargarse en producción.
2. Durante el trabajo de esta sesión se mostró en pantalla el **ID** de la llave AWS (no el secreto); queda a criterio del equipo rotarla por higiene.
3. La contraseña SAP actual debe ser una que no sea trivial; confirmar con Basis que el usuario de interfaz ya no usa la contraseña inicial.
4. Se agregó `.gitleaks.toml` para repetir el escaneo (ver `docs/seguridad-secretos.md`).
