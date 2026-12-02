import { Router } from "express";
import { z } from "zod";

import {
  clabeOculta,
  corteDeposito,
  hoyLocal,
  validarClabe,
  type DepositoHotel,
  type EstanciaPago,
  type GrupoPago,
  type PagosPendientes,
} from "../../src/lib/store.ts";
import { me, requireAuth, requirePerm } from "../auth.ts";
import { exec, newId, one, rows, tx } from "../db.ts";
import { bad, notFound } from "../http.ts";
import { day } from "../mappers.ts";
import { cifrarSecreto, descifrarSecreto, esCifrado } from "../secretos.ts";

// ───────── Pagos pendientes de hotel (Finanzas, permiso pagos_pendientes) ─────────
// El hotel se le deposita al usuario. El corte es automático (día = configuracion.dia_deposito): entran las
// estancias de folios autorizados cuyo hospedaje empieza en la semana siguiente al corte y, como "Atrasado",
// las que ya empezaron y siguen sin pagar. Las validaciones del pago (folio autorizado, no pagado, monto) y la
// bitácora viven en MySQL (trg_pagos_hotel_*); el monto lo calcula el trigger, no la API.

export const pagosRouter = Router();
pagosRouter.use(requireAuth);

type R = Record<string, unknown>;
const n = (v: unknown) => Number(v) || 0;
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida (usa aaaa-mm-dd).");

async function leerConfig(clave: string): Promise<string | null> {
  const r = await one<{ valor: unknown }>("SELECT valor FROM configuracion WHERE clave = ?", [
    clave,
  ]);
  return typeof r?.valor === "string" && r.valor ? r.valor : null;
}

/** CLABE en claro (o null). Si no se puede descifrar (APP_SECRET cambió) se avisa en lugar de tronar. */
function clabeClara(v: unknown): string | null {
  if (!v) return null;
  if (!esCifrado(v)) return String(v); // no debería pasar: la API siempre la guarda cifrada
  try {
    return descifrarSecreto(v);
  } catch {
    return "No se pudo leer (vuelve a capturarla en Usuarios)";
  }
}

function estanciaOut(r: R, corte?: string): EstanciaPago {
  const inicio = day(r.fecha_inicio)!;
  return {
    estancia_id: String(r.estancia_id),
    solicitud_id: String(r.solicitud_uid),
    folio: String(r.folio),
    empresa: String(r.empresa ?? ""),
    destino: String(r.destino ?? ""),
    hotel: String(r.hotel ?? ""),
    ciudad: (r.ciudad as string) ?? null,
    tipo_habitacion: r.tipo_habitacion === "doble" ? "doble" : "sencilla",
    fecha_inicio: inicio,
    fecha_fin: day(r.fecha_fin)!,
    noches: n(r.noches),
    tarifa: n(r.tarifa),
    // Pagada: lo que se depositó (fotografía); pendiente: tarifa × noches actual.
    monto: r.pago_id ? n(r.monto_pagado) : n(r.monto),
    atrasado: corte ? inicio <= corte : false,
  };
}

// Lista del corte: agrupada por persona (un depósito por persona), con banco y CLABE.
pagosRouter.get("/pagos-hotel/pendientes", requirePerm("pagos_pendientes"), async (req, res) => {
  const hoy = hoyLocal();
  const base = req.query.corte ? fecha.parse(String(req.query.corte)) : hoy;
  const dia = (await leerConfig("dia_deposito")) ?? "Viernes";
  // Fecha de arranque del módulo: los hospedajes anteriores se pagaron con tarjeta corporativa.
  const desde = (await leerConfig("pagos_hotel_desde")) ?? "1900-01-01";
  const c = corteDeposito(base, dia);

  const list = await rows<R>(
    `SELECT v.*, u.banco, u.clabe
       FROM v_pagos_hotel v JOIN usuarios u ON u.id = v.user_id
      WHERE v.estatus = 'Cerrado' AND v.pago_id IS NULL AND v.monto > 0
        AND v.fecha_inicio >= ? AND v.fecha_inicio <= ?
      ORDER BY v.usuario, v.fecha_inicio, v.folio`,
    [desde, c.semana_fin],
  );

  const grupos = new Map<string, GrupoPago>();
  for (const r of list) {
    const uid = String(r.user_id);
    let g = grupos.get(uid);
    if (!g) {
      g = {
        user_id: uid,
        usuario: String(r.usuario),
        correo: String(r.correo ?? ""),
        banco: (r.banco as string) || null,
        clabe: clabeClara(r.clabe),
        total: 0,
        atrasado: false,
        estancias: [],
      };
      grupos.set(uid, g);
    }
    const e = estanciaOut(r, c.corte);
    g.estancias.push(e);
    g.total = Math.round((g.total + e.monto) * 100) / 100;
    g.atrasado ||= e.atrasado;
  }
  const out: PagosPendientes = {
    ...c,
    dia_deposito: dia,
    pagos_desde: desde,
    hoy,
    grupos: [...grupos.values()],
    total: Math.round([...grupos.values()].reduce((a, g) => a + g.total, 0) * 100) / 100,
  };
  res.json(out);
});

// Registrar un depósito: todas las estancias indicadas deben ser de la misma persona.
const pagoSchema = z.object({
  estancias: z.array(z.string().min(1)).min(1, "Elige al menos un hotel a pagar."),
  corte: fecha,
  fecha_pago: fecha,
  referencia: z.string().trim().min(1, "Captura la referencia del depósito.").max(100),
  notas: z.string().trim().max(500).optional().default(""),
});

pagosRouter.post("/pagos-hotel", requirePerm("pagos_pendientes"), async (req, res) => {
  const p = pagoSchema.parse(req.body);
  const auth = me(req);
  const ids = [...new Set(p.estancias)];
  const duenos = await rows<{ user_id: string }>(
    "SELECT DISTINCT user_id FROM v_pagos_hotel WHERE estancia_id IN (?)",
    [ids],
  );
  if (duenos.length > 1) throw bad("Un depósito solo puede incluir hoteles de una misma persona.");
  const depositoId = newId("dep_");
  await tx(async (c) => {
    for (const id of ids) {
      // folio, user_id, noches, tarifa y monto los pone trg_pagos_hotel_bi (y valida autorizado / no pagado).
      await exec(
        `INSERT INTO pagos_hotel (id, deposito_id, estancia_id, solicitud_id, user_id, corte, fecha_pago,
                                  referencia, notas, pagado_por)
         VALUES (?, ?, ?, '', '', ?, ?, ?, ?, ?)`,
        [
          newId("ph_"),
          depositoId,
          id,
          p.corte,
          p.fecha_pago,
          p.referencia,
          p.notas || null,
          auth.user.id,
        ],
        c,
      );
    }
  }, auth.user.id);
  const total = await one<{ t: number }>(
    "SELECT SUM(monto) AS t FROM pagos_hotel WHERE deposito_id = ?",
    [depositoId],
  );
  res.status(201).json({ deposito_id: depositoId, total: n(total?.t) });
});

// Historial de depósitos (por fecha de pago).
pagosRouter.get("/pagos-hotel/historial", requirePerm("pagos_pendientes"), async (req, res) => {
  const desde = req.query.desde ? fecha.parse(String(req.query.desde)) : "1900-01-01";
  const hasta = req.query.hasta ? fecha.parse(String(req.query.hasta)) : "2999-12-31";
  const list = await rows<R>(
    `SELECT v.*, pu.nombre AS pagado_por_nombre
       FROM v_pagos_hotel v LEFT JOIN usuarios pu ON pu.id = v.pagado_por
      WHERE v.pago_id IS NOT NULL AND v.fecha_pago BETWEEN ? AND ?
      ORDER BY v.fecha_pago DESC, v.pagado_at DESC, v.fecha_inicio`,
    [desde, hasta],
  );
  const depositos = new Map<string, DepositoHotel>();
  for (const r of list) {
    const id = String(r.deposito_id);
    let d = depositos.get(id);
    if (!d) {
      d = {
        deposito_id: id,
        user_id: String(r.user_id),
        usuario: String(r.usuario),
        corte: day(r.corte)!,
        fecha_pago: day(r.fecha_pago)!,
        referencia: String(r.referencia ?? ""),
        notas: String(r.pago_notas ?? ""),
        total: 0,
        pagado_por: String(r.pagado_por_nombre ?? ""),
        pagado_at: String(r.pagado_at ?? ""),
        estancias: [],
      };
      depositos.set(id, d);
    }
    const { atrasado: _a, ...e } = estanciaOut(r);
    d.estancias.push(e);
    d.total = Math.round((d.total + e.monto) * 100) / 100;
  }
  res.json([...depositos.values()]);
});

// Deshacer un depósito capturado por error: las estancias regresan a pendientes (queda en bitácora).
pagosRouter.delete(
  "/pagos-hotel/depositos/:id",
  requirePerm("pagos_pendientes"),
  async (req, res) => {
    const auth = me(req);
    const r = await tx(
      (c) => exec("DELETE FROM pagos_hotel WHERE deposito_id = ?", [req.params.id], c),
      auth.user.id,
    );
    if (!r.affectedRows) throw notFound("El depósito no existe.");
    res.json({ ok: true });
  },
);

// ───────── Cuenta bancaria del usuario (Usuarios, solo gestionar_usuarios) ─────────
// No viaja en GET /usuarios (lo puede leer cualquier sesión). La CLABE se guarda cifrada (AES-256-GCM).
pagosRouter.get("/usuarios/:id/cuenta", requirePerm("gestionar_usuarios"), async (req, res) => {
  const u = await one<R>("SELECT banco, clabe FROM usuarios WHERE id = ?", [req.params.id]);
  if (!u) throw notFound("El usuario no existe.");
  res.json({ banco: (u.banco as string) ?? "", clabe: clabeClara(u.clabe) ?? "" });
});

const cuentaSchema = z.object({
  banco: z.string().trim().max(80).default(""),
  clabe: z.string().trim().default(""),
});

pagosRouter.put("/usuarios/:id/cuenta", requirePerm("gestionar_usuarios"), async (req, res) => {
  const c = cuentaSchema.parse(req.body);
  const clabe = c.clabe.replace(/\s+/g, "");
  if (clabe) {
    const err = validarClabe(clabe);
    if (err) throw bad(err);
  }
  if (clabe && !c.banco) throw bad("Captura el banco de la CLABE.");
  const antes = await one<R>("SELECT banco, clabe FROM usuarios WHERE id = ?", [req.params.id]);
  if (!antes) throw notFound("El usuario no existe.");
  const clabeAntes = clabeClara(antes.clabe);
  if ((antes.banco ?? "") === c.banco && (clabeAntes ?? "") === clabe) {
    res.json({ ok: true });
    return;
  }
  const auth = me(req);
  await tx(async (cn) => {
    await exec(
      "UPDATE usuarios SET banco = ?, clabe = ? WHERE id = ?",
      [c.banco || null, clabe ? cifrarSecreto(clabe) : null, req.params.id],
      cn,
    );
    // En la bitácora solo los últimos 4 dígitos.
    await exec(
      "CALL sp_registrar_log(?, ?, ?, ?, ?)",
      [
        "cuenta_bancaria_modificada",
        "usuario",
        String(req.params.id),
        auth.user.id,
        JSON.stringify({
          antes: { banco: antes.banco ?? null, clabe: clabeOculta(clabeAntes) },
          despues: { banco: c.banco || null, clabe: clabeOculta(clabe) },
        }),
      ],
      cn,
    );
  }, auth.user.id);
  res.json({ ok: true });
});
