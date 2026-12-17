// Seguridad de los archivos que suben los usuarios (comprobantes y fichas de depósito).
// El tipo NUNCA se toma de lo que declara el navegador: al subir se exige que la extensión esté permitida y que el
// contenido corresponda a ella; al entregar, el Content-Type sale de una lista fija según la extensión.
import type { Response } from "express";

import { bad } from "./http.ts";
import { mimePorNombre } from "./storage/index.ts";

export type TipoArchivo = "pdf" | "jpg" | "png" | "xml";

/** Un CFDI normal pesa unos cuantos KB; el tope evita que un XML gigante ocupe a la API. */
export const XML_MAX_BYTES = 1024 * 1024;

const extension = (nombre: string) => {
  const e = nombre.includes(".") ? nombre.split(".").pop()!.toLowerCase() : "";
  return e === "jpeg" ? "jpg" : e;
};

const empiezaCon = (b: Buffer, firma: number[]) => firma.every((x, i) => b[i] === x);

const FIRMA: Record<TipoArchivo, (b: Buffer) => boolean> = {
  // Algunos PDF válidos traen bytes antes de la firma; el estándar la admite dentro de los primeros 1024.
  pdf: (b) => b.subarray(0, 1024).includes("%PDF-"),
  jpg: (b) => empiezaCon(b, [0xff, 0xd8, 0xff]),
  png: (b) => empiezaCon(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  xml: (b) => b.subarray(0, 1024).toString("utf8").replace(/^\uFEFF/, "").trimStart().startsWith("<"),
};

/** Rechaza el archivo si su extensión no está permitida o su contenido no corresponde; fija el mime de confianza. */
export function validarArchivoSubido(f: Express.Multer.File, permitidos: TipoArchivo[], mensaje: string) {
  const tipo = permitidos.find((t) => t === extension(f.originalname));
  if (!tipo) throw bad(mensaje);
  if (tipo === "xml" && f.size > XML_MAX_BYTES) {
    throw bad("El XML es demasiado grande para ser una factura (máximo 1 MB). No se guardó el comprobante.");
  }
  if (!FIRMA[tipo](f.buffer)) {
    throw bad(`El contenido del archivo "${f.originalname}" no corresponde a su extensión. No se guardó.`);
  }
  f.mimetype = mimePorNombre(f.originalname);
}

/** Entrega un archivo guardado sin que el navegador pueda ejecutarlo como página (aplica también a los anteriores). */
export function entregarArchivo(res: Response, nombre: string, contenido: Buffer) {
  const tipo = extension(nombre);
  const visible = tipo in FIRMA;
  // El XML se muestra como texto: como text/xml podría traer etiquetas con código y correr en la sesión de quien lo abre.
  const mime = tipo === "xml" ? "text/plain; charset=utf-8" : mimePorNombre(nombre);
  res.setHeader("Content-Type", mime);
  res.setHeader(
    "Content-Disposition",
    `${visible ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nombre)}`,
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Sin el PDF: "sandbox" impide que Chrome abra su visor.
  if (tipo !== "pdf") {
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
  }
  res.send(contenido);
}
