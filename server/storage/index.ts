// Selección y configuración del almacén de archivos de comprobantes.
//   STORAGE_DRIVER=db     (por omisión) el contenido va en la base de datos (factura_archivos).
//   STORAGE_DRIVER=local  carpeta del servidor: STORAGE_LOCAL_DIR.
//   STORAGE_DRIVER=s3     Amazon S3: S3_BUCKET, S3_REGION, S3_ENTORNO (QAS|PROD), AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
//                         (opcional S3_ENDPOINT solo para pruebas). Ver docs/almacenamiento-aws-s3.md.
import process from "node:process";

import { AlmacenLocal } from "./local.ts";
import { AlmacenS3, configS3DeEntorno, PREFIJO_S3 } from "./s3.ts";
import { AlmacenError, type Almacen } from "./tipos.ts";

export { AlmacenError, type Almacen } from "./tipos.ts";
export { mimePorNombre } from "./ruta.ts";

export type DriverNombre = "db" | "local" | "s3";

export function driverConfigurado(): DriverNombre {
  const d = (process.env.STORAGE_DRIVER ?? "db").trim().toLowerCase();
  if (d === "" || d === "db") return "db";
  if (d === "local" || d === "s3") return d;
  throw new AlmacenError(`STORAGE_DRIVER inválido ("${d}"). Usa db, local o s3.`, 500);
}

const instancias = new Map<string, Almacen>();

function construir(driver: "local" | "s3"): Almacen {
  if (driver === "local") {
    const dir = process.env.STORAGE_LOCAL_DIR?.trim();
    if (!dir) throw new AlmacenError("Falta STORAGE_LOCAL_DIR (carpeta raíz del almacenamiento local).", 500);
    return new AlmacenLocal(dir);
  }
  return new AlmacenS3(configS3DeEntorno());
}

/** Almacén de un driver concreto (se construye una sola vez por configuración). */
export function almacenDe(driver: "local" | "s3"): Almacen {
  const clave =
    driver === "local"
      ? "local|" + process.env.STORAGE_LOCAL_DIR
      : `s3|${process.env.S3_BUCKET}|${process.env.S3_REGION}|${process.env.S3_ENTORNO}|${process.env.S3_ENDPOINT}`;
  let a = instancias.get(clave);
  if (!a) {
    a = construir(driver);
    instancias.set(clave, a);
  }
  return a;
}

/** Almacén activo para nuevos archivos; `null` cuando el driver es `db`. */
export function almacenActivo(): Almacen | null {
  const d = driverConfigurado();
  return d === "db" ? null : almacenDe(d);
}

/** Almacén al que pertenece una referencia guardada en facturas.ruta (`local:…` / `s3:…`). */
export function almacenDeRef(ref: string): Almacen {
  if (ref.startsWith("local:")) return almacenDe("local");
  if (ref.startsWith(PREFIJO_S3)) return almacenDe("s3");
  if (ref.startsWith("drive:")) throw new AlmacenError("El archivo está en Google Drive, que ya no se usa; hay que migrarlo a Amazon S3.", 500);
  throw new AlmacenError("La referencia del archivo tiene un formato desconocido.", 500);
}

/** Validación de arranque (sin red): falla con un mensaje claro si la configuración está incompleta. */
export function validarConfigAlmacen(): string {
  const d = driverConfigurado();
  if (d === "db") return "Almacenamiento de facturas: base de datos (STORAGE_DRIVER=db).";
  return `Almacenamiento de facturas: ${almacenDe(d).destino}.`;
}
