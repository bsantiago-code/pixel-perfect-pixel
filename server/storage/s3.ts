// Almacén en Amazon S3 (bucket versionado). Estructura: <ENTORNO>/<Sociedad>/<Año>/<Folio sin #>/<archivo>
// con ENTORNO = QAS | PROD (variable S3_ENTORNO). La referencia que se guarda en facturas.ruta es `s3:<llave completa>`
// (incluye el entorno: cada archivo se lee siempre de donde se guardó, aunque luego cambie S3_ENTORNO).
// Credenciales: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY del entorno (las lee el SDK); nunca a la base ni al navegador.
// Con el versionamiento activo, eliminar solo pone un marcador de borrado: el archivo se recupera dentro de la retención.
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import { carpetasDe, mimePorNombre, sanear } from "./ruta.ts";
import { AlmacenError, type Almacen, type ArchivoEntrada } from "./tipos.ts";

export const PREFIJO_S3 = "s3:";
export const ENTORNOS_S3 = ["QAS", "PROD"] as const;
export type EntornoS3 = (typeof ENTORNOS_S3)[number];

export type ConfigS3 = { bucket: string; region: string; entorno: EntornoS3; endpoint?: string };

/** Lee y valida la configuración del entorno (sin red). Lanza AlmacenError con un mensaje claro. */
export function configS3DeEntorno(env: NodeJS.ProcessEnv = process.env): ConfigS3 {
  const bucket = env.S3_BUCKET?.trim();
  if (!bucket) throw new AlmacenError("Falta S3_BUCKET (nombre del bucket de Amazon S3).", 500);
  const region = env.S3_REGION?.trim() || "us-east-1";
  const entorno = (env.S3_ENTORNO ?? "").trim().toUpperCase();
  if (!(ENTORNOS_S3 as readonly string[]).includes(entorno)) {
    throw new AlmacenError(`S3_ENTORNO inválido ("${env.S3_ENTORNO ?? ""}"). Usa QAS o PROD.`, 500);
  }
  if (!env.AWS_ACCESS_KEY_ID?.trim() || !env.AWS_SECRET_ACCESS_KEY?.trim()) {
    throw new AlmacenError("Faltan AWS_ACCESS_KEY_ID y AWS_SECRET_ACCESS_KEY en el .env del servidor.", 500);
  }
  return { bucket, region, entorno: entorno as EntornoS3, endpoint: env.S3_ENDPOINT?.trim() || undefined };
}

/** Mensaje en español para un error del SDK de S3 (sin datos sensibles). */
export function mensajeErrorS3(e: unknown): string {
  const err = e as { name?: string; Code?: string; code?: string; $metadata?: { httpStatusCode?: number }; message?: string };
  const nombre = err?.name ?? err?.Code ?? "";
  const code = err?.code ?? "";
  if (nombre === "InvalidAccessKeyId" || nombre === "SignatureDoesNotMatch") return "AWS rechazó las credenciales (revisa AWS_ACCESS_KEY_ID y AWS_SECRET_ACCESS_KEY).";
  if (nombre === "AccessDenied" || err?.$metadata?.httpStatusCode === 403) return "El usuario de AWS no tiene permiso para esta operación en el bucket.";
  if (nombre === "NoSuchBucket") return "El bucket de S3 no existe (revisa S3_BUCKET).";
  if (nombre === "PermanentRedirect" || nombre === "AuthorizationHeaderMalformed") return "La región del bucket no coincide (revisa S3_REGION).";
  if (nombre === "TimeoutError" || code === "ETIMEDOUT") return "AWS no respondió a tiempo.";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ECONNREFUSED") return "No se pudo comunicar con AWS (revisa la red).";
  return "No se pudo completar la operación con Amazon S3.";
}

export class AlmacenS3 implements Almacen {
  readonly driver = "s3" as const;
  readonly destino: string;
  private cliente: S3Client;

  constructor(private cfg: ConfigS3, cliente?: S3Client) {
    this.destino = `s3://${cfg.bucket}/${cfg.entorno}/`;
    this.cliente =
      cliente ??
      new S3Client({
        region: cfg.region,
        ...(cfg.endpoint ? { endpoint: cfg.endpoint, forcePathStyle: true } : {}),
      });
  }

  /** Llave de una referencia `s3:…`; solo acepta llaves de QAS/ o PROD/, sin ".." ni rutas absolutas. */
  llaveDe(ref: string): string {
    if (!ref.startsWith(PREFIJO_S3)) throw new AlmacenError("La referencia del archivo no es de Amazon S3.", 500);
    const llave = ref.slice(PREFIJO_S3.length);
    const [raiz, ...resto] = llave.split("/");
    if (!(ENTORNOS_S3 as readonly string[]).includes(raiz) || !resto.length || llave.split("/").some((p) => p === ".." || p === "")) {
      throw new AlmacenError("La ruta del archivo no es válida.", 400);
    }
    return llave;
  }

  private async poner(llave: string, buffer: Buffer, mime: string, sinPisar: boolean) {
    await this.cliente.send(
      new PutObjectCommand({
        Bucket: this.cfg.bucket,
        Key: llave,
        Body: buffer,
        ContentType: mime,
        ServerSideEncryption: "AES256",
        ...(sinPisar ? { IfNoneMatch: "*" } : {}),
      }),
    );
  }

  async guardar(a: ArchivoEntrada): Promise<string> {
    const base = [this.cfg.entorno, ...carpetasDe(a), sanear(a.nombre)].join("/");
    const punto = base.lastIndexOf(".");
    for (let n = 0; n < 50; n++) {
      const llave = n === 0 ? base : punto > base.lastIndexOf("/") ? `${base.slice(0, punto)} (${n})${base.slice(punto)}` : `${base} (${n})`;
      try {
        await this.poner(llave, a.buffer, a.mime || mimePorNombre(a.nombre), true);
        return PREFIJO_S3 + llave;
      } catch (e) {
        const st = (e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
        if (st === 412 || (e as { name?: string })?.name === "PreconditionFailed") continue; // ya existe: siguiente sufijo
        console.error("S3 guardar:", (e as Error).message);
        throw new AlmacenError(`No se pudo guardar el archivo en Amazon S3. ${mensajeErrorS3(e)}`);
      }
    }
    throw new AlmacenError("No se pudo guardar el archivo: ya existen demasiadas copias con ese nombre.");
  }

  async leer(ref: string): Promise<{ buffer: Buffer }> {
    const llave = this.llaveDe(ref);
    try {
      const r = await this.cliente.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: llave }));
      return { buffer: Buffer.from(await r.Body!.transformToByteArray()) };
    } catch (e) {
      if ((e as { name?: string })?.name === "NoSuchKey") throw new AlmacenError("El archivo ya no está en el almacenamiento.", 404);
      console.error("S3 leer:", (e as Error).message);
      throw new AlmacenError(`No se pudo leer el archivo de Amazon S3. ${mensajeErrorS3(e)}`);
    }
  }

  async eliminar(ref: string): Promise<void> {
    const llave = this.llaveDe(ref);
    try {
      await this.cliente.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: llave })); // marcador de borrado (versionado)
    } catch (e) {
      if ((e as { name?: string })?.name === "NoSuchKey") return;
      console.error("S3 eliminar:", (e as Error).message);
      throw new AlmacenError(`No se pudo eliminar el archivo de Amazon S3. ${mensajeErrorS3(e)}`);
    }
  }

  async probar(): Promise<{ detalle: string }> {
    const contenido = Buffer.from(`Prueba de almacenamiento ${new Date().toISOString()}`);
    const llave = `${this.cfg.entorno}/_prueba/prueba-${Date.now()}.txt`;
    try {
      await this.poner(llave, contenido, "text/plain", false);
      const leido = await this.leer(PREFIJO_S3 + llave);
      await this.eliminar(PREFIJO_S3 + llave);
      if (!leido.buffer.equals(contenido)) throw new AlmacenError("El archivo de prueba se leyó distinto de como se escribió.");
    } catch (e) {
      if (e instanceof AlmacenError) throw e;
      throw new AlmacenError(`Amazon S3 no es utilizable. ${mensajeErrorS3(e)}`);
    }
    return { detalle: `Bucket ${this.cfg.bucket} (${this.cfg.entorno}): escritura, lectura y borrado correctos.` };
  }
}
