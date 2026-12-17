import { Router } from "express";
import { z } from "zod";

import {
  normalizarListaPalabras,
  PALABRAS_DEFAULT,
  type ListasProhibidas,
} from "../../src/lib/palabras-prohibidas.ts";
import { hashPassword, me, requireAuth, requirePerm, toAuthUser } from "../auth.ts";
import { exec, newId, one, rows, tx } from "../db.ts";
import { correosInvalidos, esCorreo, listaCorreos, minutosDeHora } from "../../src/lib/alertas.ts";
import {
  CLAVES_CONFIG_SAP_ENDPOINTS,
  normalizarBaseSap,
  normalizarEndpointSap,
  urlEndpoint,
} from "../../src/lib/sap-endpoints.ts";
import { ejecutarTesoreria } from "../services/alertas.ts";
import { credencialesSap, probarServiciosSap, validarDestinoSap } from "../services/sap.ts";
import { bad, forbidden, HttpError, notFound } from "../http.ts";
import { esAlcanceEquipo, scopeUsuariosEquipo } from "../scope.ts";
import { cifrarSecreto } from "../secretos.ts";
import { almacenActivo, almacenDe, AlmacenError, driverConfigurado } from "../storage/index.ts";
import { correoOut, hotelOut, logOut, preRegistroOut, sociedadOut } from "../mappers.ts";
import {
  cargarSmtp,
  CorreoError,
  enviarCorreo,
  limpiarNombre,
  type SmtpCfg,
} from "../services/correo.ts";

export const adminRouter = Router();
adminRouter.use(requireAuth);

type R = Record<string, unknown>;

// ───────── catálogos ─────────
adminRouter.get("/catalogos", async (_req, res) => {
  const [soc, hot, ori, est] = await Promise.all([
    rows<R>("SELECT * FROM sociedades ORDER BY id"),
    // Cada hotel con los datos de contacto de su convenio vigente (activo, del año en curso; mismo criterio
    // que sp_sincronizar_catalogo_convenios) para la ficha del hotel al solicitar viáticos.
    rows<R>(
      `SELECT h.*, v.telefono AS conv_telefono, v.correo AS conv_correo, v.direccion AS conv_direccion
         FROM hoteles h
         LEFT JOIN (
           SELECT c.nombre_comercial, c.destino, c.telefono, c.correo, c.direccion,
                  ROW_NUMBER() OVER (PARTITION BY c.nombre_comercial, c.destino
                                     ORDER BY c.actualizado_at DESC, c.id DESC) AS rn
             FROM convenios c
            WHERE c.activo = 1 AND c.anio = YEAR(CURDATE())
         ) v ON v.rn = 1 AND v.nombre_comercial = h.nombre AND v.destino = h.ciudad
        ORDER BY h.id`,
    ),
    rows<R>("SELECT nombre FROM origenes ORDER BY id"),
    rows<R>("SELECT nombre FROM estados_mx ORDER BY nombre"),
  ]);
  res.json({
    sociedades: soc.map(sociedadOut),
    hoteles: hot.map(hotelOut),
    origenes: ori.map((o) => o.nombre),
    estados: est.map((e) => e.nombre),
  });
});

// ───────── configuración ─────────
export async function loadConfig(): Promise<Record<string, unknown>> {
  const list = await rows<{ clave: string; valor: unknown }>("SELECT clave, valor FROM configuracion");
  const cfg: Record<string, unknown> = {};
  for (const r of list) cfg[r.clave] = r.valor; // mysql2 ya entrega el JSON parseado
  return cfg;
}

/** Configuración para el navegador: la contraseña SMTP (cifrada en BD) nunca sale; solo si hay una guardada. */
async function configPublica(): Promise<Record<string, unknown>> {
  const cfg = await loadConfig();
  const guardada = typeof cfg.smtp_password === "string" && cfg.smtp_password !== "";
  delete cfg.smtp_password;
  cfg.smtp_password_configurada = guardada;
  // Credenciales de SAP: salen del .env (SAP_USUARIO / SAP_PASSWORD). Al navegador solo llega si están y el usuario.
  const cred = credencialesSap();
  cfg.sap_credenciales = { configuradas: !!cred, usuario: cred?.usuario ?? "" };
  return cfg;
}

// Parámetros que usan las pantallas de cualquier rol (solicitar, estatus, dashboard). El resto de la configuración
// (SMTP, SAP, alertas…) solo se entrega a quien tiene `configurar_montos`.
const CONFIG_PARA_TODOS = ["monto_comida_diario", "umbral_finanzas", "dias_comprobacion_atrasada"] as const;

adminRouter.get("/config", async (req, res) => {
  if (me(req).role.permisos.configurar_montos) {
    res.json(await configPublica());
    return;
  }
  const cfg = await loadConfig();
  res.json(Object.fromEntries(CONFIG_PARA_TODOS.filter((k) => k in cfg).map((k) => [k, cfg[k]])));
});

// Palabras prohibidas en facturas (alcohol, tabaco, higiene). Si la clave aún no existe en la BD se usan las de código.
const LISTAS_KEYS = {
  palabras_prohibidas_alcohol: "alcohol",
  palabras_prohibidas_tabaco: "tabaco",
  palabras_prohibidas_higiene: "higiene",
} as const;

export async function cargarListasProhibidas(): Promise<ListasProhibidas> {
  const cfg = await loadConfig();
  const lista = (k: keyof typeof LISTAS_KEYS, def: string[]) =>
    Array.isArray(cfg[k]) ? normalizarListaPalabras(cfg[k]) : def;
  return {
    alcohol: lista("palabras_prohibidas_alcohol", PALABRAS_DEFAULT.alcohol),
    tabaco: lista("palabras_prohibidas_tabaco", PALABRAS_DEFAULT.tabaco),
    higiene: lista("palabras_prohibidas_higiene", PALABRAS_DEFAULT.higiene),
  };
}

/** URL base y rutas de los servicios SAP: valida y normaliza (400 en español si no son válidas). */
function normalizarSapEndpoint(k: (typeof CLAVES_CONFIG_SAP_ENDPOINTS)[number], v: unknown): string {
  const r = k === "sap_url_base" ? normalizarBaseSap(v) : normalizarEndpointSap(v);
  if (!r.ok) throw bad(r.error);
  return r.valor;
}
/** Las credenciales de SAP solo pueden ir a servidores de SAP_HOSTS_PERMITIDOS (https): se valida al guardar. */
function validarDestinosSap(body: Record<string, unknown>, antes: Record<string, unknown>) {
  const baseNueva = "sap_url_base" in body ? normalizarSapEndpoint("sap_url_base", body.sap_url_base) : undefined;
  const base = baseNueva ?? antes.sap_url_base;
  if (baseNueva !== undefined) {
    const m = validarDestinoSap(baseNueva);
    if (m) throw bad(m);
  }
  for (const k of CLAVES_CONFIG_SAP_ENDPOINTS) {
    if (k === "sap_url_base" || !(k in body)) continue;
    const url = urlEndpoint(base, normalizarSapEndpoint(k, body[k]));
    const m = url ? validarDestinoSap(url) : null;
    if (m) throw bad(m);
  }
}

const cambioDestinoSmtp = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  String(a.servidor ?? "").trim().toLowerCase() !== String(b.servidor ?? "").trim().toLowerCase() ||
  String(a.usuario ?? "").trim().toLowerCase() !== String(b.usuario ?? "").trim().toLowerCase() ||
  (Number(a.puerto) || 587) !== (Number(b.puerto) || 587) ||
  (String(a.cifrado ?? "").trim().toLowerCase() || "tls") !== (String(b.cifrado ?? "").trim().toLowerCase() || "tls");

/** Si hay contraseña SMTP guardada y cambia a dónde se manda (servidor, puerto, cifrado o usuario), hay que capturarla de nuevo. */
function exigirPasswordSiCambiaDestino(
  guardada: boolean,
  antes: Record<string, unknown>,
  nuevo: Record<string, unknown>,
  passwordNueva: unknown,
) {
  if (!guardada || (typeof passwordNueva === "string" && passwordNueva !== "")) return;
  if (cambioDestinoSmtp(antes, nuevo)) {
    throw bad("Captura de nuevo la contraseña SMTP: cambiaste el servidor, el puerto, el cifrado o el usuario.");
  }
}

const esClaveSapEndpoint = (k: string): k is (typeof CLAVES_CONFIG_SAP_ENDPOINTS)[number] =>
  (CLAVES_CONFIG_SAP_ENDPOINTS as readonly string[]).includes(k);

/**
 * Alertas por correo del flujo de viáticos (Configuración → Alertas del flujo de viáticos). Devuelve el valor ya
 * validado y normalizado (listas de correos "a, b", hora "HH:MM", URL sin "/" final) o lanza un 400 en español.
 */
const ALERTAS_KEYS = {
  alertas_viaticos_activo: "interruptor",
  alertas_buzon_pruebas: "correo",
  alertas_finanzas_destinatarios: "lista",
  alertas_tesoreria_destinatarios: "lista",
  alertas_comprobacion_responsable: "lista",
  alertas_tesoreria_dia: "dia",
  alertas_tesoreria_hora: "hora",
  portal_url: "url",
} as const;

function normalizarAlerta(k: keyof typeof ALERTAS_KEYS, v: unknown): unknown {
  switch (ALERTAS_KEYS[k]) {
    case "interruptor":
      if (typeof v !== "boolean") throw bad("El interruptor de alertas debe ser sí o no.");
      return v;
    case "correo": {
      const t = String(v ?? "").trim().toLowerCase();
      if (t && !esCorreo(t)) throw bad(`El buzón de pruebas "${t}" no es un correo válido.`);
      return t;
    }
    case "lista": {
      const malos = correosInvalidos(v);
      if (malos.length) throw bad(`Correo(s) no válido(s): ${malos.join(", ")}.`);
      return listaCorreos(v).join(", ");
    }
    case "dia": {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 6) throw bad("El día de la alerta de Tesorería debe ser de domingo (0) a sábado (6).");
      return n;
    }
    case "hora": {
      const m = minutosDeHora(String(v ?? ""));
      if (m === null) throw bad("La hora de la alerta de Tesorería debe tener el formato hh:mm (por ejemplo 17:00).");
      return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    }
    case "url": {
      const t = String(v ?? "").trim().replace(/\/+$/, "");
      if (t && !/^https?:\/\/[^\s]+$/i.test(t)) throw bad("La dirección del portal debe empezar con http:// o https://.");
      return t;
    }
  }
}

const CONFIG_KEYS = new Set([
  "monto_comida_diario", "umbral_finanzas", "dia_deposito", "email_compras",
  "dias_comprobacion_atrasada", "dias_autorizacion_pendiente", "dias_recordatorio_viaje",
  "notif_email_activo", "notif_email_destinatarios", "smtp_servidor", "smtp_puerto", "smtp_usuario",
  "smtp_password", "smtp_cifrado", "smtp_remitente", "notif_plataforma_activo", "revision_automatica_activo",
  "bloquear_folio_monto_hotel", "bloquear_autorizacion_sin_presupuesto", "sat_validacion_activa",
  "sap_contabilizacion_activa", "sap_modo", ...CLAVES_CONFIG_SAP_ENDPOINTS, "pagos_hotel_desde",
  ...Object.keys(ALERTAS_KEYS),
  ...Object.keys(LISTAS_KEYS),
]);

adminRouter.put("/config", requirePerm("configurar_montos"), async (req, res) => {
  const body = z.record(z.string(), z.unknown()).parse(req.body);
  const auth = me(req);
  const antes = await loadConfig();
  const guardada = typeof antes.smtp_password === "string" && antes.smtp_password !== "";
  const dest = (k: string, previo: unknown) => (k in body ? body[k] : previo);
  exigirPasswordSiCambiaDestino(
    guardada,
    { servidor: antes.smtp_servidor, usuario: antes.smtp_usuario, puerto: antes.smtp_puerto, cifrado: antes.smtp_cifrado },
    {
      servidor: dest("smtp_servidor", antes.smtp_servidor),
      usuario: dest("smtp_usuario", antes.smtp_usuario),
      puerto: dest("smtp_puerto", antes.smtp_puerto),
      cifrado: dest("smtp_cifrado", antes.smtp_cifrado),
    },
    body.smtp_password,
  );
  validarDestinosSap(body, antes);
  await tx(async (c) => {
    for (const [k, v] of Object.entries(body)) {
      if (!CONFIG_KEYS.has(k)) continue;
      if (k in LISTAS_KEYS && !Array.isArray(v)) throw bad("Las palabras prohibidas deben ser una lista de textos.");
      if (k === "pagos_hotel_desde" && v === "") continue; // sin fecha = conservar la guardada
      if (k === "pagos_hotel_desde" && !(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))) {
        throw bad("Captura la fecha desde la que el hotel se paga por depósito.");
      }
      if (k === "smtp_password") {
        if (typeof v !== "string") throw bad("La contraseña SMTP debe ser texto.");
        if (v === "") continue; // vacío = conservar la guardada
      }
      if (k in ALERTAS_KEYS) {
        await exec(
          "INSERT INTO configuracion (clave, valor) VALUES (?, CAST(? AS JSON)) ON DUPLICATE KEY UPDATE valor = VALUES(valor)",
          [k, JSON.stringify(normalizarAlerta(k as keyof typeof ALERTAS_KEYS, v))],
          c,
        );
        continue;
      }
      if (esClaveSapEndpoint(k)) {
        await exec(
          "INSERT INTO configuracion (clave, valor) VALUES (?, CAST(? AS JSON)) ON DUPLICATE KEY UPDATE valor = VALUES(valor)",
          [k, JSON.stringify(normalizarSapEndpoint(k, v))],
          c,
        );
        continue;
      }
      if (k === "sap_contabilizacion_activa" && typeof v !== "boolean") throw bad("El interruptor de contabilización debe ser sí o no.");
      if (k === "sap_modo" && v !== "simulado" && v !== "real") throw bad("El modo de SAP debe ser simulado o real.");
      const valor =
        k in LISTAS_KEYS
          ? normalizarListaPalabras(v)
          : k === "smtp_remitente"
            ? limpiarNombre(v)
            : k === "smtp_password"
              ? cifrarSecreto(v as string) // AES-256-GCM: nunca se guarda en claro
              : v;
      await exec(
        "INSERT INTO configuracion (clave, valor) VALUES (?, CAST(? AS JSON)) ON DUPLICATE KEY UPDATE valor = VALUES(valor)",
        [k, JSON.stringify(valor)],
        c,
      );
    }
    // Bitácora de las alertas del flujo (interruptor y buzón de pruebas): quién las encendió/apagó y cuándo.
    for (const k of ["alertas_viaticos_activo", "alertas_buzon_pruebas"] as const) {
      if (k in body && JSON.stringify(antes[k] ?? null) !== JSON.stringify(normalizarAlerta(k, body[k]))) {
        await c.query("CALL sp_registrar_log(?, ?, ?, ?, ?)", [
          "config_alertas", "config", k, auth.user.id,
          JSON.stringify({ antes: antes[k] ?? null, despues: normalizarAlerta(k, body[k]) }),
        ]);
      }
    }
    for (const k of ["sap_contabilizacion_activa", "sap_modo"] as const) {
      if (k in body && JSON.stringify(antes[k] ?? null) !== JSON.stringify(body[k])) {
        await c.query("CALL sp_registrar_log(?, ?, ?, ?, ?)", [
          "config_sap", "config", k, auth.user.id,
          JSON.stringify({ antes: antes[k] ?? null, despues: body[k] }),
        ]);
      }
    }
    // Bitácora de los endpoints de SAP (URL base y rutas): quién los cambió y cuándo.
    for (const k of CLAVES_CONFIG_SAP_ENDPOINTS) {
      if (k in body && JSON.stringify(antes[k] ?? null) !== JSON.stringify(normalizarSapEndpoint(k, body[k]))) {
        await c.query("CALL sp_registrar_log(?, ?, ?, ?, ?)", [
          "config_sap_endpoints", "config", k, auth.user.id,
          JSON.stringify({ antes: antes[k] ?? null, despues: normalizarSapEndpoint(k, body[k]) }),
        ]);
      }
    }
    if (
      "bloquear_folio_monto_hotel" in body &&
      !!antes.bloquear_folio_monto_hotel !== !!body.bloquear_folio_monto_hotel
    ) {
      await c.query("CALL sp_registrar_log(?, ?, ?, ?, ?)", [
        "config_bloqueo_monto_hotel", "config", "bloquear_folio_monto_hotel", auth.user.id,
        JSON.stringify({ antes: !!antes.bloquear_folio_monto_hotel, despues: !!body.bloquear_folio_monto_hotel }),
      ]);
    }
    if (
      "bloquear_autorizacion_sin_presupuesto" in body &&
      !!antes.bloquear_autorizacion_sin_presupuesto !== !!body.bloquear_autorizacion_sin_presupuesto
    ) {
      await c.query("CALL sp_registrar_log(?, ?, ?, ?, ?)", [
        "config_bloqueo_presupuesto", "config", "bloquear_autorizacion_sin_presupuesto", auth.user.id,
        JSON.stringify({
          antes: !!antes.bloquear_autorizacion_sin_presupuesto,
          despues: !!body.bloquear_autorizacion_sin_presupuesto,
        }),
      ]);
    }
    // Cambia qué hoteles entran a Pagos pendientes: queda en bitácora.
    if ("pagos_hotel_desde" in body && antes.pagos_hotel_desde !== body.pagos_hotel_desde) {
      await c.query("CALL sp_registrar_log(?, ?, ?, ?, ?)", [
        "config_pagos_hotel_desde", "config", "pagos_hotel_desde", auth.user.id,
        JSON.stringify({ antes: antes.pagos_hotel_desde ?? null, despues: body.pagos_hotel_desde }),
      ]);
    }
  }, auth.user.id);
  res.json(await configPublica());
});

// Prueba de conexión con SAP: por cada servicio configurado hace el GET que pide el token (X-CSRF-Token: Fetch) con las
// credenciales del .env. Solo lectura. Devuelve si hubo token, no el token.
adminRouter.post("/sap/probar", requirePerm("configurar_montos"), async (_req, res) => {
  res.json({ servicios: await probarServiciosSap(await loadConfig()) });
});

// Manda ahora mismo la alerta semanal de Tesorería (prueba): respeta el interruptor de alertas y el buzón de pruebas.
adminRouter.post("/alertas/tesoreria/probar", requirePerm("configurar_montos"), async (_req, res) => {
  const r = await ejecutarTesoreria({ forzar: true });
  if (!r || r.estado === "sin_destinatarios") throw bad("No hay destinatarios válidos de Tesorería configurados.");
  res.json({
    estado: r.estado,
    para: r.para,
    redirigido: r.redirigido,
    personas: r.resumen?.personas ?? 0,
    total: r.resumen?.total ?? 0,
  });
});

// Envía un correo de prueba con los valores del formulario (no hace falta guardar antes); si la contraseña
// viene vacía se usa la guardada. Por omisión va al correo del administrador en sesión.
adminRouter.post("/config/probar-correo", requirePerm("configurar_montos"), async (req, res) => {
  const b = z
    .object({
      para: z.string().trim().email("El correo de destino no es válido.").optional(),
      smtp_servidor: z.string().optional(),
      smtp_puerto: z.coerce.number().int().min(1).max(65535).optional(),
      smtp_usuario: z.string().optional(),
      smtp_password: z.string().optional(),
      smtp_cifrado: z.string().optional(),
      smtp_remitente: z.string().optional(),
    })
    .parse(req.body);
  let g: SmtpCfg;
  try {
    // Si la guardada ya no se puede descifrar pero el formulario trae una nueva, se prueba con la nueva.
    g = await cargarSmtp({ ignorarPassword: !!b.smtp_password });
  } catch (e) {
    if (e instanceof CorreoError) throw new HttpError(e.status, e.message);
    throw e;
  }
  const cfg: SmtpCfg = {
    servidor: (b.smtp_servidor ?? g.servidor).trim(),
    puerto: b.smtp_puerto ?? g.puerto,
    usuario: (b.smtp_usuario ?? g.usuario).trim(),
    password: b.smtp_password || g.password,
    cifrado: b.smtp_cifrado || g.cifrado,
    remitente: limpiarNombre(b.smtp_remitente ?? g.remitente),
  };
  // La contraseña guardada solo se usa contra el servidor/usuario guardados; si el formulario los cambia, hay que mandar la nueva.
  exigirPasswordSiCambiaDestino(!!g.password, g, cfg, b.smtp_password);
  const para = b.para ?? me(req).user.correo;
  try {
    const r = await enviarCorreo(
      {
        para,
        asunto: "Correo de prueba — Portal de Viáticos CKL",
        cuerpo:
          "Este es un correo de prueba del Portal de Viáticos CKL.\n\nSi lo recibes, la configuración SMTP funciona correctamente.",
      },
      cfg,
    );
    res.json({ ok: true, para, remitente: r.remitente });
  } catch (e) {
    if (e instanceof CorreoError) throw new HttpError(e.status, e.message);
    throw e;
  }
});

// ───────── almacenamiento de archivos de comprobantes (BD / carpeta local / Amazon S3) ─────────
const aHttp = (e: unknown) => (e instanceof AlmacenError ? new HttpError(e.status, e.message) : e);

adminRouter.get("/almacenamiento", requirePerm("configurar_montos"), async (_req, res) => {
  try {
    const driver = driverConfigurado();
    const almacen = driver === "db" ? null : almacenDe(driver);
    const [r] = await rows<{ en_bd: number; en_almacen: number }>(
      "SELECT SUM(ruta IS NULL) AS en_bd, SUM(ruta IS NOT NULL) AS en_almacen FROM facturas",
    );
    res.json({
      driver,
      destino: almacen?.destino ?? "Base de datos",
      archivos_en_bd: Number(r?.en_bd ?? 0),
      archivos_en_almacen: Number(r?.en_almacen ?? 0),
    });
  } catch (e) {
    throw aHttp(e);
  }
});

// Escribe, lee y elimina un archivo de prueba en el almacén externo configurado.
adminRouter.post("/almacenamiento/probar", requirePerm("configurar_montos"), async (_req, res) => {
  try {
    const almacen = almacenActivo();
    if (!almacen) {
      throw bad("El almacenamiento está en modo base de datos (STORAGE_DRIVER=db): no hay un almacén externo que probar.");
    }
    const r = await almacen.probar();
    res.json({ ok: true, driver: almacen.driver, detalle: r.detalle });
  } catch (e) {
    throw aHttp(e);
  }
});

// ───────── sociedades ─────────
const sociedadSchema = z.object({
  nombre: z.string().min(1),
  rfc: z.string().min(1),
  regimen: z.string().default(""),
  cp: z.string().default(""),
  UsoCFDI: z.string().default("G03"),
  sociedad_sap: z.string().default(""),
});

adminRouter.post("/sociedades", requirePerm("configurar_montos"), async (req, res) => {
  const s = sociedadSchema.parse(req.body);
  const r = await exec(
    "INSERT INTO sociedades (nombre, rfc, regimen, cp, uso_cfdi, sociedad_sap) VALUES (?, ?, ?, ?, ?, ?)",
    [s.nombre, s.rfc, s.regimen, s.cp, s.UsoCFDI, s.sociedad_sap],
  );
  res.status(201).json(sociedadOut((await one<R>("SELECT * FROM sociedades WHERE id = ?", [r.insertId]))!));
});

adminRouter.put("/sociedades/:id", requirePerm("configurar_montos"), async (req, res) => {
  const s = sociedadSchema.parse(req.body);
  const r = await exec(
    "UPDATE sociedades SET nombre = ?, rfc = ?, regimen = ?, cp = ?, uso_cfdi = ?, sociedad_sap = ? WHERE id = ?",
    [s.nombre, s.rfc, s.regimen, s.cp, s.UsoCFDI, s.sociedad_sap, req.params.id],
  );
  if (!r.affectedRows) throw notFound();
  res.json(sociedadOut((await one<R>("SELECT * FROM sociedades WHERE id = ?", [req.params.id]))!));
});

// ───────── roles y permisos ─────────
const parsePerm = (v: unknown): Record<string, boolean> => (typeof v === "string" ? JSON.parse(v) : (v as Record<string, boolean>));

adminRouter.get("/roles", async (_req, res) => {
  const list = await rows<R>("SELECT id, nombre, permisos FROM roles ORDER BY id");
  res.json(list.map((r) => ({ id: r.id, nombre: r.nombre, permisos: parsePerm(r.permisos) })));
});

adminRouter.post("/roles", requirePerm("configurar_montos"), async (req, res) => {
  const { nombre, copiarDe } = z
    .object({ nombre: z.string().min(1), copiarDe: z.number().int().optional() })
    .parse(req.body);
  const plantilla = copiarDe ? await one<R>("SELECT permisos FROM roles WHERE id = ?", [copiarDe]) : undefined;
  const permisos = plantilla ? parsePerm(plantilla.permisos) : {};
  if (await one("SELECT id FROM roles WHERE nombre = ?", [nombre])) throw bad("Ya existe un rol con ese nombre.");
  const r = await exec("INSERT INTO roles (nombre, permisos) VALUES (?, CAST(? AS JSON))", [nombre, JSON.stringify(permisos)]);
  res.status(201).json({ id: r.insertId, nombre, permisos });
});

adminRouter.delete("/roles/:id", requirePerm("configurar_montos"), async (req, res) => {
  const rol = await one<R>("SELECT nombre FROM roles WHERE id = ?", [req.params.id]);
  if (!rol) throw notFound();
  const enUso = await one<{ n: number }>("SELECT COUNT(*) n FROM usuarios WHERE rol_id = ?", [req.params.id]);
  if (enUso && enUso.n > 0) {
    throw new HttpError(409, `No se puede eliminar "${rol.nombre}": ${enUso.n} usuario(s) lo tienen asignado.`);
  }
  await exec("DELETE FROM roles WHERE id = ?", [req.params.id]);
  res.json({ ok: true });
});

// Guardado de la matriz completa (como la pantalla de Permisos).
adminRouter.put("/roles/permisos", requirePerm("configurar_permisos"), async (req, res) => {
  const list = z
    .array(z.object({ id: z.number().int(), permisos: z.record(z.string(), z.boolean()) }))
    .parse(req.body);
  await tx(async (c) => {
    for (const r of list) {
      await exec("UPDATE roles SET permisos = CAST(? AS JSON) WHERE id = ?", [JSON.stringify(r.permisos), r.id], c);
    }
  }, me(req).user.id);
  res.json({ ok: true });
});

// ───────── usuarios ─────────
const COLS = "id, nombre, correo, rfc, rol_id, empresa, jefe_id, activo, initials, autorizado_viajar, departamento_id";

adminRouter.get("/usuarios", async (req, res) => {
  const auth = me(req);
  // Admin/Finanzas/Compras/Gestor (ver_todo) y quien gestiona usuarios ven el directorio completo. El Jefe
  // Inmediato solo a su equipo (ver scopeUsuariosEquipo); a los demás que aparecen en sus folios
  // (autorizadores, Compras) se les entrega solo el nombre, sin correo ni RFC.
  const { permisos } = auth.role;
  if (permisos.ver_todo || permisos.gestionar_usuarios) {
    const list = await rows<R>(`SELECT ${COLS} FROM usuarios ORDER BY nombre`);
    res.json(list.map(toAuthUser));
    return;
  }
  if (esAlcanceEquipo(auth)) {
    const sc = scopeUsuariosEquipo(auth);
    const list = await rows<R>(`SELECT ${COLS} FROM usuarios u WHERE ${sc.sql} ORDER BY u.nombre`, sc.params);
    const equipo = (u: R) => u.id === auth.user.id || u.jefe_id === auth.user.id || u.id === auth.user.jefe_id;
    res.json(list.map((u) => toAuthUser(equipo(u) ? u : { ...u, correo: "", rfc: "", jefe_id: null })));
    return;
  }
  // Resto de roles (p. ej. usuario): solo nombres para poder mostrar autorizadores, etc.; datos de contacto
  // únicamente del propio registro.
  const list = await rows<R>(`SELECT ${COLS} FROM usuarios ORDER BY nombre`);
  res.json(list.map((u) => toAuthUser(u.id === auth.user.id ? u : { ...u, correo: "", rfc: "", jefe_id: null })));
});

const userSchema = z.object({
  nombre: z.string().min(1, "Captura el nombre."),
  correo: z.string().min(1, "Captura el correo."),
  rfc: z.string().min(1, "Captura el RFC."),
  rol_id: z.number().int(),
  empresa: z.string().min(1),
  jefe_id: z.string().nullable().optional(),
  activo: z.boolean().default(true),
  // false = "No Autorizado para Viajar" (no puede crear solicitudes). Sin enviarlo, no cambia.
  autorizado_viajar: z.boolean().optional(),
  initials: z.string().default(""),
  // Departamento cuyo presupuesto descuentan sus viajes (opcional).
  departamento_id: z.number().int().nullable().optional(),
  password: z.string().optional(),
});

async function esAdminRol(rolId: number) {
  const r = await one<R>("SELECT nombre FROM roles WHERE id = ?", [rolId]);
  return r?.nombre === "administrador";
}

adminRouter.post("/usuarios", requirePerm("gestionar_usuarios"), async (req, res) => {
  const u = userSchema.parse(req.body);
  if (!u.password) throw bad("Captura la contraseña.");
  if ((await esAdminRol(u.rol_id)) && me(req).role.nombre !== "administrador") {
    throw forbidden("Solo un administrador puede asignar el rol de administrador.");
  }
  const id = newId("u_");
  await exec(
    `INSERT INTO usuarios (id, nombre, correo, password, rfc, rol_id, empresa, jefe_id, activo, autorizado_viajar, initials, departamento_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, u.nombre, u.correo, await hashPassword(u.password), u.rfc, u.rol_id, u.empresa, u.jefe_id ?? null, u.activo,
      u.autorizado_viajar ?? true, u.initials, u.departamento_id ?? null],
  );
  res.status(201).json(toAuthUser((await one<R>(`SELECT ${COLS} FROM usuarios WHERE id = ?`, [id]))!));
});

adminRouter.put("/usuarios/:id", requirePerm("gestionar_usuarios"), async (req, res) => {
  const u = userSchema.parse(req.body);
  const actual = await one<R>(`SELECT ${COLS} FROM usuarios WHERE id = ?`, [req.params.id]);
  if (!actual) throw notFound("El usuario no existe.");
  const soyAdmin = me(req).role.nombre === "administrador";
  if (!soyAdmin && ((await esAdminRol(Number(actual.rol_id))) || (await esAdminRol(u.rol_id)))) {
    throw forbidden("Solo un administrador puede modificar cuentas de administrador.");
  }
  const sets = ["nombre = ?", "correo = ?", "rfc = ?", "rol_id = ?", "empresa = ?", "jefe_id = ?", "activo = ?", "initials = ?"];
  const params: unknown[] = [u.nombre, u.correo, u.rfc, u.rol_id, u.empresa, u.jefe_id ?? null, u.activo, u.initials];
  if (u.autorizado_viajar !== undefined) {
    sets.push("autorizado_viajar = ?");
    params.push(u.autorizado_viajar);
  }
  // Sin la clave en el cuerpo (p. ej. el interruptor de Activo) se conserva el departamento actual.
  if (u.departamento_id !== undefined) {
    sets.push("departamento_id = ?");
    params.push(u.departamento_id);
  }
  if (u.password) {
    sets.push("password = ?");
    params.push(await hashPassword(u.password));
  }
  // En transacción para que trg_usuarios_au registre en la bitácora quién cambió el departamento.
  await tx((c) => exec(`UPDATE usuarios SET ${sets.join(", ")} WHERE id = ?`, [...params, req.params.id], c), me(req).user.id);
  res.json(toAuthUser((await one<R>(`SELECT ${COLS} FROM usuarios WHERE id = ?`, [req.params.id]))!));
});


// ───────── bitácora y correos simulados ─────────
// Solo Configuración (admin), Convenios (Compras) y Presupuestos (Finanzas) la consumen; ver_reportes (Jefe) no la abre porque
// la bitácora trae movimientos de todos los usuarios.
adminRouter.get("/logs", requirePerm("configurar_montos", "gestionar_convenios", "gestionar_presupuestos"), async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 1000);
  const entidad = typeof req.query.entidad === "string" ? req.query.entidad : null;
  const entidadId = typeof req.query.entidad_id === "string" ? req.query.entidad_id : null;
  const where: string[] = [];
  const params: unknown[] = [];
  if (entidad) { where.push("entidad = ?"); params.push(entidad); }
  if (entidadId) { where.push("entidad_id = ?"); params.push(entidadId); }
  const list = await rows<R>(
    `SELECT * FROM logs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY fecha DESC LIMIT ?`,
    [...params, limit],
  );
  res.json(list.map(logOut));
});

adminRouter.get("/correos", requirePerm("configurar_montos"), async (_req, res) => {
  const list = await rows<R>("SELECT * FROM correos ORDER BY fecha DESC LIMIT 200");
  res.json(list.map(correoOut));
});
