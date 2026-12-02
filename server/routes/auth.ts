import { randomInt } from "node:crypto";

import { Router } from "express";
import multer from "multer";
import { z } from "zod";

import { CARATULA_MAX_BYTES, validarClabe } from "../../src/lib/clabe.ts";
import { evaluarContrasena, PASSWORD_MIN_LENGTH } from "../../src/lib/store.ts";
import {
  closeSession,
  findUserByIdentifier,
  hashPassword,
  loadRole,
  me,
  openSession,
  optionalAuth,
  requireAuth,
  toAuthUser,
  verifyPassword,
} from "../auth.ts";
import { exec, newId, one, tx } from "../db.ts";
import { bad, HttpError } from "../http.ts";
import { huellaCodigo } from "../secretos.ts";
import { revisarCaratula } from "../services/caratula.ts";

export const authRouter = Router();

const RESET_TTL_MIN = 10;

authRouter.post("/auth/login", async (req, res) => {
  const { identifier, password } = z
    .object({ identifier: z.string().min(1), password: z.string().min(1) })
    .parse(req.body);
  const u = await findUserByIdentifier(identifier);
  const stored = u ? String(u.password) : "";
  if (!u || !u.activo || !(await verifyPassword(stored, password))) {
    throw new HttpError(401, "Usuario o contraseña incorrectos.", "BAD_CREDENTIALS");
  }
  await openSession(res, String(u.id));
  const user = toAuthUser(u);
  res.json({ user, role: await loadRole(user.rol_id) });
});

authRouter.post("/auth/logout", async (req, res) => {
  await closeSession(req, res);
  res.json({ ok: true });
});

// Sin sesión responde 200 con user: null (así la página de login no genera errores 401 en consola).
authRouter.get("/auth/me", optionalAuth, (req, res) => {
  if (!req.auth) return void res.json({ user: null, role: null });
  res.json({ user: req.auth.user, role: req.auth.role });
});

authRouter.post("/auth/cambiar-contrasena", requireAuth, async (req, res) => {
  const { actual, nueva } = z.object({ actual: z.string().min(1), nueva: z.string().min(1) }).parse(req.body);
  const { user } = me(req);
  const row = await one<{ password: string }>("SELECT password FROM usuarios WHERE id = ?", [user.id]);
  if (!row || !(await verifyPassword(row.password, actual))) {
    throw new HttpError(400, "La contraseña actual no es correcta.", "ACTUAL_INCORRECTA");
  }
  const reglas = evaluarContrasena(nueva, user);
  if (!reglas.longitud) throw bad(`La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  if (!reglas.noComun) throw bad("La contraseña es demasiado común o fácil de adivinar.");
  if (nueva === actual) throw bad("La nueva contraseña debe ser distinta de la actual.");
  await exec("UPDATE usuarios SET password = ? WHERE id = ?", [await hashPassword(nueva), user.id]);
  res.json({ ok: true });
});

// Sin servidor de correo: el código se devuelve en la respuesta ("correo simulado").
authRouter.post("/auth/reset/solicitar", async (req, res) => {
  const { identifier } = z.object({ identifier: z.string().min(1) }).parse(req.body);
  const u = await findUserByIdentifier(identifier);
  if (!u || !u.activo) throw new HttpError(404, "No encontramos una cuenta activa con ese RFC/usuario.");
  const code = String(randomInt(100000, 1000000));
  // Se guarda solo la huella del código; el código en claro únicamente viaja en esta respuesta ("correo simulado").
  await exec("INSERT INTO reset_codes (id, user_id, code) VALUES (?, ?, ?)", [newId("rc_"), u.id, huellaCodigo(code)]);
  res.json({ code, correo: u.correo });
});

authRouter.post("/auth/reset/confirmar", async (req, res) => {
  const { identifier, code, nueva } = z
    .object({ identifier: z.string().min(1), code: z.string().min(1), nueva: z.string().min(1) })
    .parse(req.body);
  if (nueva.length < PASSWORD_MIN_LENGTH) throw bad(`La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  const u = await findUserByIdentifier(identifier);
  const match = u
    ? await one<{ id: string }>(
        `SELECT id FROM reset_codes
          WHERE user_id = ? AND code = ? AND used = 0
            AND created_at >= DATE_SUB(NOW(3), INTERVAL ${RESET_TTL_MIN} MINUTE)
          ORDER BY created_at DESC LIMIT 1`,
        [u.id, huellaCodigo(code)],
      )
    : undefined;
  if (!u || !match) throw bad("Código inválido o expirado.");
  await exec("UPDATE reset_codes SET used = 1 WHERE id = ?", [match.id]);
  await exec("UPDATE usuarios SET password = ? WHERE id = ?", [await hashPassword(nueva), u.id]);
  res.json({ ok: true });
});

// Pre-registro público (el administrador lo revisa en Usuarios → Pre-Registros).
// multipart/form-data: campos de texto + `caratula` (carátula del Estado de Cuenta, obligatoria).
const uploadCaratula = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CARATULA_MAX_BYTES, files: 1 },
});

authRouter.post("/prealtas", uploadCaratula.single("caratula"), async (req, res) => {
  const f = z
    .object({
      nombre: z.string().trim().min(1, "Captura tu nombre."),
      correo: z.string().trim().min(1, "Captura tu correo."),
      rfc: z.string().trim().optional().default(""),
      banco: z.string().trim().optional().default(""),
      cuenta: z.string().trim().optional().default(""),
      clabe: z.string().optional().default(""),
      sociedad: z.string().optional().default(""),
      password: z.string().min(1, "Captura una contraseña."),
    })
    .parse(req.body ?? {});

  const clabe = validarClabe(f.clabe);
  if (!clabe.ok) throw bad(clabe.error);
  const banco = clabe.banco ?? f.banco;
  if (!banco) throw bad("Captura el nombre de tu banco.");

  const existente = await one(
    `SELECT 'usuario' AS origen FROM usuarios WHERE correo = ?
     UNION ALL SELECT 'prealta' FROM prealtas WHERE correo = ? AND status = 'pendiente' LIMIT 1`,
    [f.correo, f.correo],
  );
  if (existente) {
    throw new HttpError(
      409,
      existente.origen === "usuario"
        ? "Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña."
        : "Ya hay un Pre-Registro pendiente con ese correo; espera a que el administrador lo revise.",
    );
  }

  const archivo = req.file;
  const revision = await revisarCaratula(archivo, clabe.clabe);
  const hash = await hashPassword(f.password);
  const id = newId("pa_");
  await tx(async (c) => {
    await exec(
      `INSERT INTO prealtas (id, nombre, correo, rfc, banco, cuenta, clabe, sociedad, password, status, clabe_en_caratula)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?)`,
      [id, f.nombre, f.correo, f.rfc.toUpperCase(), banco, f.cuenta, clabe.clabe, f.sociedad, hash, revision.clabeEnCaratula],
      c,
    );
    await exec(
      "INSERT INTO prealta_archivos (prealta_id, nombre, mime, tamano, contenido) VALUES (?, ?, ?, ?, ?)",
      [id, archivo!.originalname.slice(0, 200), revision.mime, archivo!.size, archivo!.buffer],
      c,
    );
  });
  res.status(201).json({ ok: true, clabe_en_caratula: revision.clabeEnCaratula });
});
