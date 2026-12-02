import type { Auth } from "./auth.ts";

// Roles con visibilidad extendida (4 meses); el resto, 2 (igual que visibilityMonthsBack en el front).
const EXTENDED = ["administrador", "finanzas", "compras_corporativas", "jefe_inmediato"];

/** Alcance de equipo (Jefe Inmediato): ve lo propio y lo de sus subordinados directos, no todo. */
export const esAlcanceEquipo = ({ role }: Auth) => !!role.permisos.ver_equipo && !role.permisos.ver_todo;

/**
 * Directorio de usuarios visible para un rol de alcance de equipo: él mismo, sus subordinados directos,
 * su propio jefe y quienes aparecen en datos de su alcance (autorizaron, validaron, compensaron o
 * decidieron una revisión de monto) para que la UI siga mostrando sus nombres.
 * Devuelve el WHERE (alias `u` sobre `usuarios`) y `equipo`: ids cuyos datos de contacto sí se entregan.
 */
export function scopeUsuariosEquipo(auth: Auth): { sql: string; params: unknown[] } {
  const sc = scopeSolicitudes(auth, false);
  const ref = (tabla: string, col: string, alias: string) =>
    `u.id IN (SELECT ${alias}.${col} FROM ${tabla} ${alias} JOIN solicitudes s ON s.folio = ${alias}.solicitud_id
               WHERE ${alias}.${col} IS NOT NULL AND ${sc.sql})`;
  const sql = [
    "u.id = ?",
    "u.jefe_id = ?",
    "u.id = (SELECT jefe_id FROM usuarios WHERE id = ?)",
    ref("autorizaciones", "user_id", "a"),
    ref("comprobantes_gasto", "validado_por", "c"),
    ref("revisiones_monto", "user_id", "r"),
    ref("revisiones_monto", "decidido_por", "r2"),
    ref("compensaciones", "compensado_por", "k"),
  ].join(" OR ");
  const id = auth.user.id;
  return { sql: `(${sql})`, params: [id, id, id, ...Array(5).fill(sc.params).flat()] };
}

/**
 * Cláusula SQL de alcance para `solicitudes` con alias `s`:
 *  - ver_todo → todo; ver_equipo → su equipo (jefe_id) + propias; otro → solo propias.
 *  - ventana de fechas: 4 o 2 meses según el rol (`conVentana` = false la omite, p. ej. en detalle por id).
 */
export function scopeSolicitudes(auth: Auth, conVentana = true): { sql: string; params: unknown[] } {
  const { user, role } = auth;
  const parts: string[] = [];
  const params: unknown[] = [];
  if (role.permisos.ver_todo) {
    parts.push("1=1");
  } else if (role.permisos.ver_equipo) {
    parts.push("(s.user_id = ? OR s.user_id IN (SELECT id FROM usuarios WHERE jefe_id = ?))");
    params.push(user.id, user.id);
  } else {
    parts.push("s.user_id = ?");
    params.push(user.id);
  }
  if (conVentana) {
    const meses = EXTENDED.includes(role.nombre) ? 4 : 2;
    parts.push("s.created_at >= DATE_SUB(NOW(), INTERVAL ? MONTH)");
    params.push(meses);
  }
  return { sql: parts.join(" AND "), params };
}
