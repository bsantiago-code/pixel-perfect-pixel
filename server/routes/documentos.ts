import { Router } from "express";
import multer from "multer";
import { z } from "zod";

import { me, requireAuth, requirePerm } from "../auth.ts";
import { exec, newId, one, rows } from "../db.ts";
import { bad, notFound } from "../http.ts";

// Políticas y Manuales: autoservicio. Cualquier usuario con sesión consulta y descarga; solo quien tiene
// `gestionar_documentos` (administrador) sube, edita o retira documentos. El archivo vive en la BD (LONGBLOB).
export const documentosRouter = Router();
documentosRouter.use(requireAuth);

type R = Record<string, unknown>;

export const DOCUMENTO_MAX_BYTES = 25 * 1024 * 1024;
const EXTENSIONES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: DOCUMENTO_MAX_BYTES, files: 1 } });

const datos = z.object({
  titulo: z.string().trim().min(1, "Captura el título del documento.").max(150),
  categoria: z.enum(["manual", "politica"], { message: "Elige si es un manual o una política." }),
  descripcion: z.string().trim().max(500).default(""),
});

const COLS = `d.id, d.titulo, d.categoria, d.descripcion, d.archivo_nombre, d.tamano, d.created_at, d.updated_at,
              d.subido_por, u.nombre AS subido_por_nombre`;

const out = (r: R) => ({
  id: r.id,
  titulo: r.titulo,
  categoria: r.categoria,
  descripcion: r.descripcion,
  archivo_nombre: r.archivo_nombre,
  tamano: Number(r.tamano),
  subido_por: r.subido_por ?? null,
  subido_por_nombre: r.subido_por_nombre ?? null,
  created_at: String(r.created_at),
  updated_at: String(r.updated_at),
});

/** Valida extensión y firma del archivo (para no aceptar un .exe renombrado a .pdf). */
function validarArchivo(f: Express.Multer.File | undefined) {
  if (!f) throw bad("Adjunta el archivo del documento.");
  f.originalname = Buffer.from(f.originalname, "latin1").toString("utf8");
  const ext = f.originalname.split(".").pop()?.toLowerCase() ?? "";
  if (!EXTENSIONES[ext]) throw bad("Formato no válido. Usa PDF, Word, Excel o PowerPoint.");
  const b = f.buffer;
  const esPdf = b.subarray(0, 4).toString("latin1") === "%PDF";
  const esZip = b[0] === 0x50 && b[1] === 0x4b; // docx / xlsx / pptx
  const esOle = b[0] === 0xd0 && b[1] === 0xcf; // doc / xls / ppt antiguos
  const ok = ext === "pdf" ? esPdf : ["docx", "xlsx", "pptx"].includes(ext) ? esZip : esOle;
  if (!ok) throw bad("El contenido del archivo no corresponde a su extensión.");
  return { ext, mime: EXTENSIONES[ext] };
}

documentosRouter.get("/documentos", async (_req, res) => {
  const r = await rows<R>(
    `SELECT ${COLS} FROM documentos d LEFT JOIN usuarios u ON u.id = d.subido_por
      ORDER BY d.categoria, d.titulo`,
  );
  res.json(r.map(out));
});

documentosRouter.get("/documentos/:id/archivo", async (req, res) => {
  const d = await one<R>("SELECT archivo_nombre, mime, contenido FROM documentos WHERE id = ?", [req.params.id]);
  if (!d) throw notFound("El documento no existe.");
  const nombre = encodeURIComponent(String(d.archivo_nombre));
  const descargar = req.query.descargar === "1" || d.mime !== "application/pdf";
  res.setHeader("Content-Type", String(d.mime));
  res.setHeader("Content-Disposition", `${descargar ? "attachment" : "inline"}; filename*=UTF-8''${nombre}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-cache");
  res.send(d.contenido as Buffer);
});

documentosRouter.post("/documentos", requirePerm("gestionar_documentos"), upload.single("archivo"), async (req, res) => {
  const b = datos.parse(req.body);
  const { mime } = validarArchivo(req.file);
  const f = req.file!;
  const id = newId("doc_");
  await exec(
    `INSERT INTO documentos (id, titulo, categoria, descripcion, archivo_nombre, mime, tamano, contenido, subido_por)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, b.titulo, b.categoria, b.descripcion, f.originalname, mime, f.size, f.buffer, me(req).user.id],
  );
  await exec("CALL sp_registrar_log('documento_publicado', 'documento', ?, ?, JSON_OBJECT('titulo', ?, 'categoria', ?))", [
    id, me(req).user.id, b.titulo, b.categoria,
  ]);
  const r = await one<R>(`SELECT ${COLS} FROM documentos d LEFT JOIN usuarios u ON u.id = d.subido_por WHERE d.id = ?`, [id]);
  res.status(201).json(out(r!));
});

// Actualiza los datos; el archivo es opcional (si viene, reemplaza al anterior).
documentosRouter.put("/documentos/:id", requirePerm("gestionar_documentos"), upload.single("archivo"), async (req, res) => {
  const b = datos.parse(req.body);
  if (!(await one("SELECT 1 FROM documentos WHERE id = ?", [req.params.id]))) throw notFound("El documento no existe.");
  if (req.file) {
    const { mime } = validarArchivo(req.file);
    await exec(
      "UPDATE documentos SET titulo = ?, categoria = ?, descripcion = ?, archivo_nombre = ?, mime = ?, tamano = ?, contenido = ? WHERE id = ?",
      [b.titulo, b.categoria, b.descripcion, req.file.originalname, mime, req.file.size, req.file.buffer, req.params.id],
    );
  } else {
    await exec("UPDATE documentos SET titulo = ?, categoria = ?, descripcion = ? WHERE id = ?", [
      b.titulo, b.categoria, b.descripcion, req.params.id,
    ]);
  }
  await exec("CALL sp_registrar_log('documento_actualizado', 'documento', ?, ?, JSON_OBJECT('titulo', ?))", [
    req.params.id, me(req).user.id, b.titulo,
  ]);
  const r = await one<R>(`SELECT ${COLS} FROM documentos d LEFT JOIN usuarios u ON u.id = d.subido_por WHERE d.id = ?`, [req.params.id]);
  res.json(out(r!));
});

documentosRouter.delete("/documentos/:id", requirePerm("gestionar_documentos"), async (req, res) => {
  const d = await one<R>("SELECT titulo FROM documentos WHERE id = ?", [req.params.id]);
  if (!d) throw notFound("El documento no existe.");
  await exec("DELETE FROM documentos WHERE id = ?", [req.params.id]);
  await exec("CALL sp_registrar_log('documento_retirado', 'documento', ?, ?, JSON_OBJECT('titulo', ?))", [
    req.params.id, me(req).user.id, d.titulo,
  ]);
  res.json({ ok: true });
});
