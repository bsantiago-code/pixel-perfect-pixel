# Almacenamiento de comprobantes en Amazon S3

Los XML/PDF/fotos de los comprobantes se guardan en el bucket **`ck-viaticos`** (us-east-1, versionamiento activo, retención de 30 días).

```
s3://ck-viaticos/QAS/<Sociedad>/<Año>/<Folio>/<archivo>
s3://ck-viaticos/PROD/<Sociedad>/<Año>/<Folio>/<archivo>
```

## Configuración (`.env.local` o el `.env` del servidor)
```
STORAGE_DRIVER=s3
S3_BUCKET=ck-viaticos
S3_REGION=us-east-1
S3_ENTORNO=QAS          # QAS | PROD
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```
- **Pasar de QAS a PROD** = cambiar `S3_ENTORNO=PROD` y reiniciar la API. Las llaves nunca se guardan en git, en la base ni se envían al navegador.
- En `facturas.ruta` se guarda `s3:<llave completa>` (incluye QAS/PROD): cada archivo se lee de donde se guardó aunque después cambie `S3_ENTORNO`.
- Permisos del usuario IAM: agregar, descargar, listar y eliminar (`s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:ListBucket`). Idealmente, llaves/política distintas por prefijo (`QAS/*`, `PROD/*`).
- Al quitar un comprobante el archivo se elimina con un marcador de borrado: gracias al versionamiento se puede recuperar durante la retención (30 días).
- Certificado/red: la API debe poder salir a `s3.us-east-1.amazonaws.com` (HTTPS).
- Rotación de llaves: crear una nueva en IAM, actualizar `.env`, reiniciar la API y desactivar la anterior.

## Pruebas
- Configuración → **Almacenamiento de facturas → Probar almacenamiento**: escribe, lee y borra un archivo en `<ENTORNO>/_prueba/`.
- Mover archivos que ya estaban en la base de datos: `npm run storage:migrar -- --dry-run` y luego sin `--dry-run`.
- Sin AWS: `scripts/pruebas/mock-s3.mjs` (simulador local) con `S3_ENDPOINT=http://127.0.0.1:4566`; `prob-s3-almacen.mts`, `e2e-s3.mjs`.
