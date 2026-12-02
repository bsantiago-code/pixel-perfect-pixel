// Alertas por correo del flujo de viáticos (Solicitud y Comprobación) + recordatorio semanal a Tesorería.
// Todo pasa por `enviar()`:
//   · interruptor `alertas_viaticos_activo` apagado → el correo solo se REGISTRA en `correos` con estado 'omitido'
//     (no sale; sirve para probar sin molestar a nadie). Si está encendido manda el estado normal (SMTP / simulado);
//   · `alertas_buzon_pruebas` con valor → todo se redirige a ese buzón con el asunto "[PRUEBA → destinatarios reales]";
//   · los correos se despachan DESPUÉS de registrarlos y un fallo nunca rompe la operación que los provocó.
// Las funciones `avisar…` se llaman con la operación ya confirmada y NO lanzan errores.
import { debeEnviarTesoreria, DIAS_ALERTA, esCorreo, listaCorreos, partesMexico } from "../../src/lib/alertas.ts";
import { corteDeposito } from "../../src/lib/store.ts";
import { exec, getPool, one, rows, type Db } from "../db.ts";
import { despacharCorreos, encolarCorreos, estadoCorreoActual } from "./correo.ts";

type R = Record<string, unknown>;

const fmt = (v: unknown) =>
  "$" + (Number(v) || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const firma = "\n\n— Portal de Viáticos CKL (mensaje automático, no respondas a este correo)";

// ───────── configuración ─────────
async function leerCfg(db: Db = getPool()): Promise<Record<string, unknown>> {
  const list = await rows<{ clave: string; valor: unknown }>(
    `SELECT clave, valor FROM configuracion
      WHERE clave LIKE 'alertas\\_%' OR clave IN ('portal_url', 'dia_deposito', 'pagos_hotel_desde')`,
    [],
    db,
  );
  return Object.fromEntries(list.map((r) => [r.clave, r.valor]));
}
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const enlace = (cfg: Record<string, unknown>, ruta: string) => {
  const base = texto(cfg.portal_url).replace(/\/+$/, "");
  return base ? `${base}${ruta}` : "";
};

// ───────── envío ─────────
export type Destino = { id?: string | null; correo: string | null | undefined };

export type ResultadoEnvio = {
  ids: string[];
  estado: "omitido" | "simulado" | "pendiente" | "sin_destinatarios";
  para: string[];
  redirigido: boolean;
};

/** Registra (y deja listo para despachar) un correo del flujo. Devuelve los ids `pendiente` para despacharCorreos(). */
export async function enviar(
  db: Db,
  p: { tipo: string; ref: string; destinos: Destino[]; asunto: string; cuerpo: string },
  cfgPrevia?: Record<string, unknown>,
): Promise<ResultadoEnvio> {
  const cfg = cfgPrevia ?? (await leerCfg(db));
  const vistos = new Set<string>();
  const reales: { id: string; correo: string }[] = [];
  for (const d of p.destinos) {
    const correo = (d.correo ?? "").trim().toLowerCase();
    if (!correo || !esCorreo(correo) || vistos.has(correo)) continue;
    vistos.add(correo);
    reales.push({ id: d.id ?? "", correo });
  }
  if (!reales.length) return { ids: [], estado: "sin_destinatarios", para: [], redirigido: false };

  let destinatarios = reales;
  let asunto = p.asunto;
  let cuerpo = p.cuerpo;
  const buzon = texto(cfg.alertas_buzon_pruebas).toLowerCase();
  const redirigido = !!buzon && esCorreo(buzon);
  if (redirigido) {
    const lista = reales.map((r) => r.correo).join(", ");
    destinatarios = [{ id: "", correo: buzon }];
    asunto = `[PRUEBA → ${lista}] ${p.asunto}`;
    cuerpo = `(Correo de prueba: en producción este mensaje llegaría a: ${lista})\n\n${p.cuerpo}`;
  }
  const activo = cfg.alertas_viaticos_activo === true;
  const estado = activo ? await estadoCorreoActual(db) : "omitido";
  const ids = await encolarCorreos(db, {
    destinatarios,
    asunto: asunto.slice(0, 255),
    cuerpo,
    referencia: `${p.tipo}:${p.ref}`.slice(0, 40),
    estado,
  });
  return { ids, estado, para: destinatarios.map((d) => d.correo), redirigido };
}

/** Ejecuta un aviso sin dejar que un fallo se propague a la operación que lo provocó. */
async function seguro(nombre: string, fn: () => Promise<ResultadoEnvio[] | ResultadoEnvio>): Promise<void> {
  try {
    const r = await fn();
    for (const x of Array.isArray(r) ? r : [r]) despacharCorreos(x.ids);
  } catch (e) {
    console.error(`Alerta "${nombre}" no se pudo registrar:`, e instanceof Error ? e.message : e);
  }
}

// ───────── datos de la solicitud ─────────
async function cargarSolicitud(clave: { id?: string; folio?: string }, db: Db = getPool()) {
  const s = await one<R>(
    `SELECT s.*, u.id AS sol_id, u.nombre AS sol_nombre, u.correo AS sol_correo, j.id AS jefe_uid,
            j.nombre AS jefe_nombre, j.correo AS jefe_correo
       FROM solicitudes s
       JOIN usuarios u ON u.id = s.user_id
       LEFT JOIN usuarios j ON j.id = u.jefe_id
      WHERE ${clave.id ? "s.id" : "s.folio"} = ?`,
    [clave.id ?? clave.folio],
    db,
  );
  return s;
}

function datosViaje(s: R): string {
  return [
    `Folio: ${s.folio}`,
    `Solicitante: ${s.sol_nombre}`,
    `Sociedad: ${s.empresa}`,
    `Destino: ${s.destino_resumen}`,
    `Tipo de viaje: ${s.tipo_viaje}`,
    `Motivo: ${s.motivo}`,
    `Monto solicitado: ${fmt(s.monto_total)}`,
  ].join("\n");
}

// ───────── Flujo de SOLICITUD ─────────

/** Una persona envió una solicitud: se avisa a su jefe inmediato. */
export function avisarSolicitudCreada(solicitudId: string): Promise<void> {
  return seguro("solicitud creada", async () => {
    const s = await cargarSolicitud({ id: solicitudId });
    if (!s) return [];
    if (!s.jefe_correo) {
      console.warn(`Alerta: ${s.sol_nombre} no tiene jefe inmediato asignado; no se avisa de la solicitud ${s.folio}.`);
      return [];
    }
    const cfg = await leerCfg();
    const url = enlace(cfg, "/estatus");
    return enviar(getPool(), {
      tipo: "sol_nueva",
      ref: String(s.folio),
      destinos: [{ id: String(s.jefe_uid), correo: String(s.jefe_correo) }],
      asunto: `Nueva solicitud de viáticos ${s.folio} — ${s.sol_nombre}`,
      cuerpo:
        `Hola ${s.jefe_nombre},\n\n${s.sol_nombre} envió una solicitud de viáticos que requiere tu autorización.\n\n` +
        `${datosViaje(s)}\n\nIngresa al portal para autorizarla o rechazarla${url ? `: ${url}` : "."}` +
        firma,
    }, cfg);
  });
}

type EstadoSol = { jefe_status?: unknown; finanzas_status?: unknown; estatus?: unknown };

/**
 * Alguien autorizó o rechazó. `antes` / `despues` = la solicitud antes y después del procedimiento (para saber si fue el
 * paso del jefe o el de Finanzas). Jefe → solicitante (y Finanzas si falta su autorización). Finanzas → solicitante y jefe.
 */
export function avisarDecision(p: {
  solicitudId: string;
  antes: EstadoSol;
  despues: EstadoSol;
  decision: "autorizado" | "rechazado";
  decisor: string;
  nota?: string | null;
}): Promise<void> {
  return seguro("decisión", async () => {
    const s = await cargarSolicitud({ id: p.solicitudId });
    if (!s) return [];
    const cfg = await leerCfg();
    const url = enlace(cfg, "/estatus");
    const jefePaso = p.antes.jefe_status === "Pendiente" && p.despues.jefe_status !== "Pendiente";
    const finPaso = !jefePaso && p.antes.finanzas_status === "Pendiente" && p.despues.finanzas_status !== "Pendiente";
    if (!jefePaso && !finPaso) return [];
    const quien = jefePaso ? "tu jefe inmediato" : "Finanzas";
    const verbo = p.decision === "autorizado" ? "autorizada" : "rechazada";
    const motivo = p.decision === "rechazado" && p.nota ? `\nMotivo: ${p.nota}` : "";
    const esperaFinanzas = p.decision === "autorizado" && jefePaso && p.despues.estatus !== "Cerrado";
    const resultado =
      p.decision === "rechazado"
        ? "Su estatus es Rechazada."
        : esperaFinanzas
          ? "Por el monto, ahora pasa a autorización de Finanzas."
          : "Ya está autorizada: puedes continuar con tu viaje y su comprobación.";
    const mensajes: ResultadoEnvio[] = [];

    // Solicitante (y, tras Finanzas, también el jefe inmediato)
    const destinos: Destino[] = [{ id: String(s.sol_id), correo: String(s.sol_correo) }];
    if (finPaso && s.jefe_correo) destinos.push({ id: String(s.jefe_uid), correo: String(s.jefe_correo) });
    mensajes.push(
      await enviar(getPool(), {
        tipo: jefePaso ? "sol_jefe" : "sol_fin",
        ref: String(s.folio),
        destinos,
        asunto: `Solicitud ${s.folio} ${verbo} por ${jefePaso ? "tu jefe" : "Finanzas"}`,
        cuerpo:
          `Hola,\n\nLa solicitud de viáticos ${s.folio} de ${s.sol_nombre} fue ${verbo} por ${p.decisor} (${quien}).${motivo}\n` +
          `${resultado}\n\n${datosViaje(s)}${url ? `\n\nDetalle: ${url}` : ""}` +
          firma,
      }, cfg),
    );

    // Falta la segunda autorización: aviso a Finanzas
    if (esperaFinanzas) {
      const fin = listaCorreos(cfg.alertas_finanzas_destinatarios);
      mensajes.push(
        await enviar(getPool(), {
          tipo: "sol_req_fin",
          ref: String(s.folio),
          destinos: fin.map((correo) => ({ correo })),
          asunto: `Solicitud ${s.folio} requiere autorización de Finanzas — ${fmt(s.monto_total)}`,
          cuerpo:
            `Hola,\n\nLa solicitud ${s.folio} de ${s.sol_nombre} ya fue autorizada por su jefe inmediato (${p.decisor}) y, por su monto, ` +
            `requiere una segunda autorización de Finanzas.\n\n${datosViaje(s)}\n\nIngresa al portal para autorizarla o rechazarla${url ? `: ${url}` : "."}` +
            firma,
        }, cfg),
      );
    }
    return mensajes;
  });
}

// ───────── Flujo de COMPROBACIÓN ─────────

/** El folio quedó comprobado al 100 %: se avisa a la persona que da seguimiento (Jessica Morales). */
export function avisarComprobacionLista(folio: string): Promise<void> {
  return seguro("comprobación lista", async () => {
    const s = await cargarSolicitud({ folio });
    if (!s) return [];
    const cfg = await leerCfg();
    const url = enlace(cfg, `/comprobacion`);
    return enviar(getPool(), {
      tipo: "comp_lista",
      ref: folio,
      destinos: listaCorreos(cfg.alertas_comprobacion_responsable).map((correo) => ({ correo })),
      asunto: `Comprobación lista para revisión — ${folio} (${s.sol_nombre})`,
      cuerpo:
        `Hola,\n\n${s.sol_nombre} terminó de cargar la comprobación del folio ${folio} (100 % comprobado). Ya puedes revisar sus facturas, ` +
        `validar cada concepto o dejar observaciones.\n\n${datosViaje(s)}${url ? `\n\nRevisar: ${url}?solicitudId=${s.id}` : ""}` +
        firma,
    }, cfg);
  });
}

/** El usuario cargó la ficha de un depósito sobrante: aviso a quien da seguimiento. */
export function avisarDepositoSobrante(p: { folio: string; monto: number; archivo: string; quien: string }): Promise<void> {
  return seguro("depósito sobrante", async () => {
    const s = await cargarSolicitud({ folio: p.folio });
    if (!s) return [];
    const cfg = await leerCfg();
    const url = enlace(cfg, `/comprobacion`);
    return enviar(getPool(), {
      tipo: "comp_deposito",
      ref: p.folio,
      destinos: listaCorreos(cfg.alertas_comprobacion_responsable).map((correo) => ({ correo })),
      asunto: `Depósito sobrante cargado — ${p.folio} (${s.sol_nombre})`,
      cuerpo:
        `Hola,\n\n${p.quien} cargó la ficha de un depósito sobrante del folio ${p.folio}: ${fmt(p.monto)} (archivo ${p.archivo}).\n` +
        `Se suma a lo comprobado del folio.${url ? `\n\nRevisar: ${url}?solicitudId=${s.id}` : ""}` +
        firma,
    }, cfg);
  });
}

/** Compras aceptó la comprobación (todo validado) o dejó una observación / quitó una validación: aviso al usuario. */
export function avisarResultadoValidacion(p: {
  folio: string;
  tipo: "aceptada" | "observacion";
  quien: string;
  concepto?: string;
  nota?: string | null;
}): Promise<void> {
  return seguro("validación", async () => {
    const s = await cargarSolicitud({ folio: p.folio });
    if (!s) return [];
    const cfg = await leerCfg();
    const url = enlace(cfg, `/comprobacion`);
    const aceptada = p.tipo === "aceptada";
    return enviar(getPool(), {
      tipo: aceptada ? "comp_ok" : "comp_obs",
      ref: p.folio,
      destinos: [{ id: String(s.sol_id), correo: String(s.sol_correo) }],
      asunto: aceptada
        ? `Tu comprobación del folio ${p.folio} fue aceptada`
        : `Observación en tu comprobación del folio ${p.folio}`,
      cuerpo: aceptada
        ? `Hola ${s.sol_nombre},\n\n${p.quien} revisó tu comprobación del folio ${p.folio} y validó todos los conceptos. ¡Gracias!${url ? `\n\nDetalle: ${url}?solicitudId=${s.id}` : ""}${firma}`
        : `Hola ${s.sol_nombre},\n\n${p.quien} revisó tu comprobación del folio ${p.folio} y tiene una observación${p.concepto ? ` en el concepto ${p.concepto}` : ""}:\n\n` +
          `${p.nota?.trim() ? `“${p.nota.trim()}”` : "El concepto ya no está validado; revisa tus comprobantes."}\n\n` +
          `Corrige lo necesario en el portal.${url ? `\n\nComprobación: ${url}?solicitudId=${s.id}` : ""}${firma}`,
    }, cfg);
  });
}

// ───────── Recordatorio semanal a Tesorería ─────────

export type ResumenCorte = { corte: string; personas: number; estancias: number; total: number; lineas: string[] };

/** Resumen (sin datos bancarios) de los depósitos de hotel del corte vigente. */
export async function resumenCorte(fechaMx: string, cfg: Record<string, unknown>, db: Db = getPool()): Promise<ResumenCorte> {
  const dia = texto(cfg.dia_deposito) || "Viernes";
  const desde = texto(cfg.pagos_hotel_desde) || "1900-01-01";
  const c = corteDeposito(fechaMx, dia);
  const list = await rows<R>(
    `SELECT v.user_id, v.usuario, COUNT(*) AS estancias, SUM(v.monto) AS total
       FROM v_pagos_hotel v
      WHERE v.estatus = 'Cerrado' AND v.pago_id IS NULL AND v.monto > 0
        AND v.fecha_inicio >= ? AND v.fecha_inicio <= ?
      GROUP BY v.user_id, v.usuario
      ORDER BY v.usuario`,
    [desde, c.semana_fin],
    db,
  );
  const total = Math.round(list.reduce((a, r) => a + (Number(r.total) || 0), 0) * 100) / 100;
  return {
    corte: c.corte,
    personas: list.length,
    estancias: list.reduce((a, r) => a + (Number(r.estancias) || 0), 0),
    total,
    lineas: list.map((r) => `  • ${r.usuario}: ${fmt(r.total)} (${r.estancias} hospedaje${Number(r.estancias) === 1 ? "" : "s"})`),
  };
}

/**
 * Manda el recordatorio de Tesorería. Con `forzar` (botón de prueba) siempre se manda; si no, solo cuando toca según
 * el día/hora configurados (hora de México) y una sola vez por día (tabla alertas_programadas).
 */
export async function ejecutarTesoreria(
  opciones: { ahora?: Date; forzar?: boolean } = {},
): Promise<(ResultadoEnvio & { resumen?: ResumenCorte; enviado: boolean }) | null> {
  const ahora = opciones.ahora ?? new Date();
  const cfg = await leerCfg();
  const partes = partesMexico(ahora);
  if (!opciones.forzar) {
    const dia = Number(cfg.alertas_tesoreria_dia);
    const ya = await one<R>("SELECT 1 FROM alertas_programadas WHERE clave = 'tesoreria_semanal' AND periodo = ?", [partes.fecha]);
    const d = debeEnviarTesoreria(ahora, { dia: Number.isInteger(dia) ? dia : 4, hora: texto(cfg.alertas_tesoreria_hora) || "17:00" }, !!ya);
    if (!d.enviar) return null;
    // Marca atómica: si otra instancia la insertó primero, esta no envía.
    const r = await exec("INSERT IGNORE INTO alertas_programadas (clave, periodo) VALUES ('tesoreria_semanal', ?)", [d.periodo]);
    if (!r.affectedRows) return null;
  }
  const resumen = await resumenCorte(partes.fecha, cfg);
  const url = enlace(cfg, "/pagos");
  const diaNombre = DIAS_ALERTA[partes.dia];
  const cuerpo =
    `Hola,\n\nSe encuentra listo en el portal el corte de pagos de la semana (corte del ${resumen.corte}), para el pago masivo.\n\n` +
    (resumen.personas
      ? `Resumen: ${resumen.personas} depósito${resumen.personas === 1 ? "" : "s"} (${resumen.estancias} hospedaje${resumen.estancias === 1 ? "" : "s"}) por un total de ${fmt(resumen.total)}.\n\n${resumen.lineas.join("\n")}\n`
      : "Este corte no tiene depósitos pendientes.\n") +
    `\nConsúltalo en Pagos pendientes${url ? `: ${url}` : " del portal"}.` +
    firma;
  const r = await enviar(getPool(), {
    tipo: "tesoreria",
    ref: partes.fecha,
    destinos: listaCorreos(cfg.alertas_tesoreria_destinatarios).map((correo) => ({ correo })),
    asunto: `Pagos listos para tesorería — corte ${resumen.corte} (${diaNombre} ${partes.fecha})`,
    cuerpo,
  }, cfg);
  despacharCorreos(r.ids);
  return { ...r, resumen, enviado: r.estado !== "sin_destinatarios" };
}

// ───────── programador ─────────
let temporizador: NodeJS.Timeout | null = null;

/** Revisa cada minuto si toca una alerta semanal. Es seguro llamarlo una vez al arrancar la API. */
export function iniciarProgramador(): void {
  if (temporizador) return;
  const revisar = () =>
    ejecutarTesoreria().catch((e) => console.error("Alerta semanal de Tesorería falló:", e instanceof Error ? e.message : e));
  temporizador = setInterval(revisar, 60_000);
  temporizador.unref?.();
  setTimeout(revisar, 15_000).unref?.();
}
