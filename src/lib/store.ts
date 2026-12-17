// Portal de Viáticos CKL — tipos del dominio y funciones PURAS de apoyo.
// Los datos viven en MySQL y se consumen por la API (server/) con los hooks de src/lib/queries.ts.

export type Role = {
  id: number;
  // string (no unión literal): los administradores pueden dar de alta roles
  // nuevos desde Configuración, así que el set de nombres válidos es dinámico.
  nombre: string;
  permisos: Record<string, boolean>;
};

export type User = {
  id: string;
  nombre: string;
  correo: string;
  // La API nunca devuelve la contraseña; solo se envía al crear o cambiar una cuenta.
  password?: string;
  rfc: string;
  rol_id: number;
  empresa: string;
  jefe_id: string | null;
  activo: boolean;
  initials: string;
  // false = "No Autorizado para Viajar": puede entrar al portal pero no crear solicitudes (lo habilita su jefe inmediato).
  autorizado_viajar?: boolean;
  // Departamento cuyo presupuesto descuentan sus viajes (null = sin asignar).
  departamento_id?: number | null;
};


export type Sociedad = {
  id: number;
  nombre: string;
  rfc: string;
  regimen: string;
  cp: string;
  UsoCFDI: string;
  sociedad_sap: string;
};

export type Hotel = {
  id: number;
  nombre: string;
  ciudad: string;
  estado: string;
  tarifa_base: number;
  activo: boolean;
  // Tarifa por noche en habitación doble (si el hotel ofrece los dos tipos). La de
  // habitación sencilla es `tarifa_base`.
  tarifa_doble?: number | null;
  // Presente cuando el hotel lo mantiene un convenio (ver sincronizarCatalogoConvenios).
  convenio_clave?: string;
  // Contacto del convenio vigente, para reservar (ficha del hotel en Solicitar).
  telefono?: string;
  correo?: string;
  direccion?: string;
};

export type TipoHabitacion = "sencilla" | "doble";

// Tarifa predeterminada por noche de un hotel según el tipo de habitación elegido.
export function tarifaHotel(h: Pick<Hotel, "tarifa_base" | "tarifa_doble"> | undefined, tipo: TipoHabitacion = "sencilla") {
  if (!h) return 0;
  return tipo === "doble" && h.tarifa_doble && h.tarifa_doble > 0 ? h.tarifa_doble : h.tarifa_base;
}

// Precio con centavos solo cuando los tiene (tarifas de convenio como $737.50).
export function fmtTarifa(n: number) {
  return Number.isInteger(n)
    ? fmtMoney(n)
    : "$" + n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export type Solicitud = {
  id: string;
  folio: string;
  user_id: string;
  fecha: string;
  empresa: string;
  origen: string;
  destino_resumen: string;
  tipo_viaje: string;
  motivo: string;
  personas_count: number;
  personas_nombres: string;
  monto_total: number;
  jefe_status: "Pendiente" | "Autorizado" | "Rechazado";
  finanzas_status: "Pendiente" | "Autorizado" | "Rechazado" | "N/A";
  estatus: "Abierto" | "Cerrado" | "Rechazado";
  comprobante_viaje: string | null;
  nota_rechazo?: string;
  created_at: string;
};

export type Autorizacion = {
  /** Folio de la solicitud (`Solicitud.folio`), no su id interno. Llave: (solicitud_id, user_id). */
  solicitud_id: string;
  rol_autorizador: string;
  user_id: string;
  user_nombre: string;
  status: "autorizado" | "rechazado";
  fecha: string;
  nota: string;
};

export type ComprobanteGasto = {
  /** Folio de la solicitud (`Solicitud.folio`). Llave del renglón: (solicitud_id, concepto). */
  solicitud_id: string;
  concepto: string;
  monto_solicitado: number;
  monto_comprobado: number;
  status_renglon: "comprobado" | "parcialmente_comprobado" | "pendiente" | "no_aplica";
  // Validación de Compras Corporativas (opcionales: datos anteriores no los traen).
  validado?: boolean;
  validado_por?: string;
  validado_fecha?: string;
  nota_validacion?: string;
};

// Ficha de depósito del sobrante: el viajero reintegra lo que no gastó. Tabla aparte; su monto suma al comprobado
// del folio (sin acción a SAP por ahora). El archivo se abre con `url`.
export type Deposito = {
  id: string;
  solicitud_id: string;
  monto: number;
  archivo: string;
  fecha?: string; // ISO con hora
  creado_por?: string | null;
  creado_por_nombre?: string | null;
  url: string;
};

export function fmtMoney(n: number): string {
  return "$" + n.toLocaleString("es-MX", { maximumFractionDigits: 0 });
}

// ───────── Estatus visible ─────────
// El valor guardado en Solicitud.estatus sigue siendo Abierto/Cerrado/Rechazado
// (retrocompatibilidad con datos sembrados y persistidos). Lo que ve el usuario
// se deriva de ese valor + el avance de comprobación:
//   Abierto → "Pendiente" · Rechazado → "Rechazado"
//   Cerrado sin comprobar por completo → "Autorizado" · Cerrado y comprobado → "Comprobado"
export type EstatusVisible = "Pendiente" | "Autorizado" | "Comprobado" | "Rechazado";

export const ESTATUS_VISIBLES: EstatusVisible[] = [
  "Pendiente",
  "Autorizado",
  "Comprobado",
  "Rechazado",
];

// Avance de comprobación de un folio: comprobado solo cuando el total
// comprobado iguala al total solicitado (>0) sumando todos sus renglones.
// `soloAvion` limita el cálculo al concepto "Avión" (vista del gestor de vuelos).
export function avanceComprobacion(
  comprobantes: ComprobanteGasto[],
  folio: string, // Solicitud.folio (ComprobanteGasto.solicitud_id guarda el folio)
  soloAvion = false,
  depositos: Pick<Deposito, "solicitud_id" | "monto">[] = [],
) {
  const filas = comprobantes
    .filter((c) => c.solicitud_id === folio)
    .filter((c) => !soloAvion || c.concepto === "Avión");
  const solicitado = filas.reduce((a, r) => a + r.monto_solicitado, 0);
  // El depósito sobrante suma al comprobado del folio (no aplica a la vista del gestor de vuelos).
  const dep = soloAvion
    ? 0
    : depositos.filter((d) => d.solicitud_id === folio).reduce((a, d) => a + d.monto, 0);
  const comprobado = Math.round((filas.reduce((a, r) => a + r.monto_comprobado, 0) + dep) * 100) / 100;
  const completo = solicitado > 0 && comprobado === solicitado;
  const pct = solicitado > 0 ? Math.min(100, Math.round((comprobado / solicitado) * 100)) : 0;
  return { solicitado, comprobado, completo, pct };
}

export function estatusVisible(estatus: string, comprobado: boolean): EstatusVisible {
  if (estatus === "Cerrado") return comprobado ? "Comprobado" : "Autorizado";
  if (estatus === "Rechazado") return "Rechazado";
  return "Pendiente";
}

// ───────── Autorización y "requieren mi acción" ─────────
/**
 * Paso de autorización que `userId` puede dar al folio ("jefe" | "finanzas") o false.
 * Nadie autoriza su propia solicitud. El paso de jefe no depende del monto; el umbral solo decide si además
 * hace falta Finanzas (exigir monto ≤ umbral al jefe dejaba sin autorizador las solicitudes de monto alto).
 */
export function pasoAutorizacion(
  s: Pick<Solicitud, "estatus" | "user_id" | "jefe_status" | "finanzas_status" | "monto_total">,
  userId: string | undefined,
  permisos: Record<string, boolean> | undefined,
  umbral: number,
): "jefe" | "finanzas" | false {
  if (!permisos || s.estatus !== "Abierto" || s.user_id === userId) return false;
  if (permisos.autorizar_lte5000 && s.jefe_status === "Pendiente") return "jefe";
  if (
    permisos.autorizar_gt5000 &&
    s.monto_total > umbral &&
    s.jefe_status === "Autorizado" &&
    s.finanzas_status === "Pendiente"
  )
    return "finanzas";
  return false;
}

/**
 * Filtro por omisión de Estatus ("Requieren mi acción"): lo que el usuario tiene que atender hoy.
 *  - Quien autoriza (jefe, Finanzas): folios que le toca autorizar.
 *  - Compras (validar_comprobacion): folios comprobados al 100 % que aún no valida.
 *  - Finanzas / Compras (compensar_viaje): folios comprobados y validados que falta compensar.
 *  - Dueño del folio: sus folios pendientes de autorizar y los autorizados que falta comprobar.
 * Los comprobados, rechazados, ya validados y compensados quedan fuera (se ven eligiendo otro filtro).
 */
export function requiereAccion(
  s: Pick<Solicitud, "estatus" | "user_id" | "jefe_status" | "finanzas_status" | "monto_total">,
  ctx: {
    userId: string | undefined;
    permisos: Record<string, boolean> | undefined;
    umbral: number;
    comprobado: boolean;
    validado: boolean;
    compensado: boolean;
  },
): boolean {
  const { userId, permisos, umbral, comprobado, validado, compensado } = ctx;
  if (compensado) return false; // viaje cerrado: ya no requiere acción de nadie
  if (pasoAutorizacion(s, userId, permisos, umbral)) return true;
  const ajeno = s.user_id !== userId; // nadie valida ni compensa su propio viaje
  if (ajeno && permisos?.validar_comprobacion && s.estatus === "Cerrado" && comprobado && !validado) return true;
  if (ajeno && permisos?.compensar_viaje && s.estatus === "Cerrado" && comprobado && validado) return true;
  if (s.user_id === userId) {
    if (s.estatus === "Abierto") return true;
    if (s.estatus === "Cerrado" && !comprobado) return true;
  }
  return false;
}

// ───────── Nueva solicitud: folios sin comprobar ─────────
// Un usuario con este número (o más) de folios autorizados (Cerrado) y sin
// comprobar por completo no puede generar una nueva solicitud hasta concluir
// la comprobación de alguno.
export const MAX_FOLIOS_SIN_COMPROBAR = 2;

export function foliosSinComprobar(
  userId: string,
  solicitudes: Solicitud[],
  comprobantes: ComprobanteGasto[],
): Solicitud[] {
  return solicitudes.filter(
    (s) =>
      s.user_id === userId &&
      s.estatus === "Cerrado" &&
      !avanceComprobacion(comprobantes, s.folio).completo,
  );
}

// ───────── Cambio de contraseña ─────────
const CONTRASENAS_COMUNES = [
  "password", "contrasena", "contraseña", "admin", "administrador", "qwerty",
  "abcdef", "letmein", "welcome", "bienvenido", "cklass", "viaticos", "viáticos",
  "123456", "12345678", "iloveyou", "monkey", "dragon", "football", "futbol",
];

export const PASSWORD_MIN_LENGTH = 6;

export function evaluarContrasena(nueva: string, user: Pick<User, "correo" | "nombre">) {
  const lower = nueva.toLowerCase();
  const usuarioCorreo = user.correo.split("@")[0].toLowerCase();
  const longitud = nueva.length >= PASSWORD_MIN_LENGTH;
  const todoIgual = /^(.)\1+$/.test(nueva);
  const secuencia = /(0123|1234|2345|3456|4567|5678|6789|abcd|qwer)/i.test(nueva);
  const comun =
    CONTRASENAS_COMUNES.some((c) => lower.includes(c)) ||
    (usuarioCorreo.length >= 4 && lower.includes(usuarioCorreo)) ||
    todoIgual ||
    secuencia;
  return { longitud, noComun: nueva.length > 0 && !comun };
}

// ───────── Validación de Compras Corporativas ─────────
// Compras revisa, concepto por concepto, que las facturas de un folio ya
// comprobado por completo sean reales (casilla "Validado" + "Nota" opcional).
// Solo cuentan los renglones con monto solicitado > 0 (un renglón en $0 no tiene
// factura que validar).
export function avanceValidacion(comprobantes: ComprobanteGasto[], folio: string) {
  const filas = comprobantes.filter(
    (c) => c.solicitud_id === folio && c.monto_solicitado > 0,
  );
  const validados = filas.filter((c) => c.validado).length;
  return {
    total: filas.length,
    validados,
    completa: filas.length > 0 && validados === filas.length,
  };
}

// Los roles guardados antes de que existiera "validar_comprobacion" no lo traen: se
// le da a Compras Corporativas sin tocar el resto de sus permisos (ni los ajustes
// que el admin ya haya hecho en la matriz de Permisos).
//
// Aplica a "compras_corporativas" y también a roles de Compras creados a mano desde
// Configuración (p. ej. "compras_corp"): cualquier rol cuyo nombre empiece con "compras"
// y que aún no tenga la clave. Si el admin ya la definió (true o false) no se toca.

// ───────── Montos manuales de hotel: revisión de Compras ─────────
// Cuando una solicitud se guarda con un hotel cuyo "Monto manual por noche" es
// distinto al predeterminado del catálogo, se abre una revisión para Compras
// (campanita del portal + correo informativo). Compras la acepta o rechaza con un
// comentario; la revisión resuelta se oculta de su lista al día siguiente.
// ───────── Compensar viaje (Finanzas / Compras) ─────────
// Cierre del viaje: con el folio comprobado al 100 % y validado por Compras se decide si se reembolsa al viajero
// lo que gastó de más (facturas por encima de lo solicitado). Un folio compensado queda congelado y sale de las
// vistas por omisión.
export type DecisionCompensacion = "reembolsar" | "no_reembolsar" | "sin_excedente";

export type Compensacion = {
  id: string;
  solicitud_id: string;
  decision: DecisionCompensacion;
  monto_solicitado: number;
  monto_comprobado: number;
  monto_excedente: number;
  monto_reembolso: number;
  comentario?: string;
  compensado_por: string;
  compensado_at: string; // ISO con hora
  documento_sap?: string; // documento contable que confirmó SAP al compensar (si la contabilización estaba activa)
};

export type ResumenCompensacion = {
  conceptos: {
    concepto: string;
    solicitado: number;
    comprobado: number;
    facturado: number;
    excedente: number;
    validado: boolean;
  }[];
  solicitado: number;
  comprobado: number; // incluye los depósitos sobrantes
  depositos: number; // depósito sobrante (suma al comprobado del folio)
  facturado: number;
  excedente: number;
  comprobadoCompleto: boolean;
  validadoCompleto: boolean;
};

export const DECISION_COMPENSACION: Record<DecisionCompensacion, string> = {
  reembolsar: "Se reembolsa el excedente",
  no_reembolsar: "No se reembolsa el excedente",
  sin_excedente: "Sin gasto excedente",
};

export type RevisionMontoManual = {
  id: string;
  solicitud_id: string;
  folio: string;
  user_id: string; // quien solicitó
  destino_estado: string;
  hotel_stay_id: string;
  hotel_id: number; // 0 = sin hotel de catálogo
  hotel_nombre: string;
  tipo_habitacion?: TipoHabitacion; // ausente = sencilla
  tarifa_default: number; // por noche, del catálogo (0 si no hay hotel de catálogo)
  monto_manual: number; // por noche, el que capturó el usuario
  motivo?: string; // por qué el usuario cambió el monto
  noches: number;
  fecha_inicio: string;
  fecha_fin: string;
  creada_at: string; // ISO con hora
  estado: "pendiente" | "aceptado" | "rechazado";
  // false cuando una edición de la solicitud la dejó sin efecto (otro hotel/monto): ya no
  // se muestra en la campanita ni bloquea el folio. Ausente = vigente.
  vigente?: boolean;
  decidido_por?: string;
  decidido_at?: string; // ISO con hora
  comentario?: string;
};

// Cada correo queda registrado aquí: "simulado" (sin servidor SMTP), "omitido" (correos desactivados),
// "pendiente" → "enviado" | "error" (envío real por SMTP).
export type CorreoSimulado = {
  id: string;
  fecha: string; // ISO con hora
  para: string; // correo
  usuario_id: string;
  asunto: string;
  cuerpo: string;
  referencia: string; // id de la revisión
  estado: "simulado" | "omitido" | "pendiente" | "enviado" | "error"; // "omitido": correos desactivados en Configuración
  remitente?: string; // "Nombre" <correo> con el que salió (solo enviados)
  detalle_error?: string; // motivo cuando estado = "error"
};

// Bitácora de eventos (tabla `logs`: id, fecha, tipo, entidad, entidad_id, usuario_id, detalle JSON).
export type LogEvento = {
  id: string;
  fecha: string; // ISO con hora
  tipo: string;
  entidad: string;
  entidad_id: string;
  usuario_id: string | null;
  detalle: Record<string, unknown>;
};

const dos = (n: number) => String(n).padStart(2, "0");
// Fecha local (YYYY-MM-DD), no UTC: "al día siguiente" se cuenta por día natural del usuario.
export function hoyLocal(d: Date = new Date()) {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}
export function fechaLocal(iso: string) {
  return hoyLocal(new Date(iso));
}

// Una revisión se muestra mientras esté pendiente y, una vez resuelta, solo durante
// el día en que se resolvió: al día siguiente desaparece de la lista.
export function revisionVisible(r: RevisionMontoManual, hoy: string = hoyLocal()) {
  if (r.vigente === false) return false;
  return r.estado === "pendiente" || (!!r.decidido_at && fechaLocal(r.decidido_at) === hoy);
}

// Bloqueo de autorización por monto manual de hotel (parámetro de Configuración
// "bloquear_folio_monto_hotel"). Devuelve el motivo si el folio está bloqueado o null.
// Pendiente de Compras → bloqueado; rechazado por Compras → bloqueado hasta que el
// solicitante edite la solicitud (la edición deja sin efecto la revisión rechazada);
// aceptado → libre. Con el parámetro apagado (por omisión) nunca bloquea.
export function bloqueoMontoHotel(
  folio: string, // Solicitud.folio (RevisionMontoManual.solicitud_id guarda el folio)
  revisiones: RevisionMontoManual[],
  config: { bloquear_folio_monto_hotel?: boolean },
): string | null {
  if (!config.bloquear_folio_monto_hotel) return null;
  const vigentes = revisiones.filter((r) => r.solicitud_id === folio && r.vigente !== false);
  const rechazada = vigentes.find((r) => r.estado === "rechazado");
  if (rechazada) {
    return `Bloqueado: Compras rechazó el monto manual de hotel (${rechazada.hotel_nombre}). El solicitante debe editar la solicitud.`;
  }
  const pendiente = vigentes.find((r) => r.estado === "pendiente");
  if (pendiente) {
    return `Bloqueado: el monto manual de hotel (${pendiente.hotel_nombre}) está pendiente de revisión de Compras.`;
  }
  return null;
}

// Usuarios activos cuyo rol puede revisar montos manuales (Compras Corporativas y Compras Corp).

// ───────── Presupuestos por departamento (Admin / Finanzas) ─────────
// Bolsas por departamento y rango de fechas (por omisión un mes). Lo ejercido lo calcula MySQL
// (v_presupuestos) con los folios autorizados cuya fecha de solicitud cae en el rango; aquí solo
// hay tipos y cálculos de presentación.
export type Departamento = { id: number; nombre: string; activo: boolean };

export type Presupuesto = {
  id: string;
  departamento_id: number;
  departamento: string;
  fecha_inicio: string; // yyyy-mm-dd
  fecha_fin: string; // yyyy-mm-dd
  monto: number;
  notas: string;
  ejercido: number; // folios autorizados
  disponible: number; // monto − ejercido (puede ser negativo si se autorizó de más)
  folios_autorizados: number;
  por_autorizar: number; // folios aún pendientes (no descuentan)
  folios_por_autorizar: number;
  comprobado: number;
};

/** Presupuesto que le toca a un folio (detalle en Estatus, solo para quien autoriza). */
export type PresupuestoFolio = {
  departamento_id: number | null;
  departamento: string | null;
  presupuesto: Presupuesto | null;
};

/** 'yyyy-mm-dd' → 'dd/mm/yyyy'. */
export function fmtFechaIso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

const isoDe = (d: Date) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const fechaDe = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** Primer y último día del mes de `hoy` (periodo por omisión de una bolsa nueva). */
export function mesDe(hoy: string = hoyLocal()): { fecha_inicio: string; fecha_fin: string } {
  const d = fechaDe(hoy);
  return {
    fecha_inicio: isoDe(new Date(d.getFullYear(), d.getMonth(), 1)),
    fecha_fin: isoDe(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
  };
}

/**
 * Periodo que sigue a una bolsa (botón "Renovar"): empieza al día siguiente de su fin. Si la bolsa era un mes
 * calendario completo, la nueva es el mes siguiente completo; si no, dura los mismos días.
 */
export function periodoSiguiente(p: { fecha_inicio: string; fecha_fin: string }) {
  const ini = fechaDe(p.fecha_inicio);
  const fin = fechaDe(p.fecha_fin);
  const nuevoIni = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1);
  const mesCompleto =
    ini.getDate() === 1 &&
    ini.getMonth() === fin.getMonth() &&
    ini.getFullYear() === fin.getFullYear() &&
    new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1).getDate() === 1;
  if (mesCompleto) return mesDe(isoDe(nuevoIni));
  const dias = Math.round((fin.getTime() - ini.getTime()) / 86400000);
  return {
    fecha_inicio: isoDe(nuevoIni),
    fecha_fin: isoDe(new Date(nuevoIni.getFullYear(), nuevoIni.getMonth(), nuevoIni.getDate() + dias)),
  };
}

/** % ejercido de una bolsa (0 si el monto es 0 y no hay gasto; 100+ si se rebasó). */
export function pctEjercido(p: Pick<Presupuesto, "monto" | "ejercido">): number {
  if (p.monto <= 0) return p.ejercido > 0 ? 100 : 0;
  return Math.round((p.ejercido / p.monto) * 100);
}

/**
 * Cómo queda el presupuesto si se autoriza el folio. Mismo criterio que sp_autorizar_solicitud: un folio
 * Abierto aún no está contado en lo ejercido; si no hay bolsa o el disponible no alcanza, "excede". Con el
 * parámetro `bloquear_autorizacion_sin_presupuesto` activo eso bloquea la autorización (el servidor lo exige).
 */
export function evaluarPresupuestoFolio(
  info: PresupuestoFolio | undefined | null,
  folio: Pick<Solicitud, "monto_total" | "estatus" | "fecha">,
  config: { bloquear_autorizacion_sin_presupuesto?: boolean },
): { excede: boolean; mensaje: string; bloqueo: string | null } | null {
  if (!info) return null;
  if (info.departamento_id == null) {
    return {
      excede: false,
      mensaje: "El solicitante no tiene departamento asignado: este folio no descuenta de ningún presupuesto.",
      bloqueo: null,
    };
  }
  const p = info.presupuesto;
  const bloquea = folio.estatus === "Abierto" && !!config.bloquear_autorizacion_sin_presupuesto;
  if (!p) {
    const mensaje = `El departamento ${info.departamento} no tiene presupuesto para el ${folio.fecha}.`;
    return { excede: true, mensaje, bloqueo: bloquea ? `Bloqueado: ${mensaje}` : null };
  }
  // Si el folio ya está autorizado, su monto ya está dentro de lo ejercido.
  const restante = folio.estatus === "Abierto" ? p.disponible - folio.monto_total : p.disponible;
  const excede = folio.estatus === "Abierto" && restante < 0;
  const mensaje = excede
    ? `Este folio (${fmtMoney(folio.monto_total)}) excede el disponible de ${info.departamento} (${fmtMoney(p.disponible)}) por ${fmtMoney(-restante)}.`
    : folio.estatus === "Abierto"
      ? `Si se autoriza, a ${info.departamento} le quedan ${fmtMoney(restante)} disponibles.`
      : `Disponible de ${info.departamento}: ${fmtMoney(restante)}.`;
  return { excede, mensaje, bloqueo: excede && bloquea ? `Bloqueado: ${mensaje}` : null };
}

// ───────── Convenios con hoteles (Compras Corporativas) ─────────
// Altas, bajas y modificaciones de los convenios con hoteles. La "baja" es lógica
// (activo: false, con motivo y fecha) para conservar el historial; cada movimiento
// queda en la bitácora (tabla `logs`).
export type Convenio = {
  id: string;
  anio: number;
  tipo_sucursal: string;
  no_sucursal: string;
  destino: string; // ciudad
  estado: string; // estado de la República (con el que Solicitar ubica el hotel)
  nombre_comercial: string;
  costo_sencilla: number; // por noche
  costo_doble: number | null; // por noche (opcional)
  no_proveedor: string;
  razon_social: string;
  telefono: string;
  contacto: string;
  banco: string;
  correo: string;
  direccion?: string; // dirección del hotel (ficha al solicitar)
  notas: string;
  activo: boolean;
  baja_motivo?: string;
  baja_fecha?: string; // ISO
  creado_at: string; // ISO
  actualizado_at: string; // ISO
};

// ───────── Pagos pendientes de hotel (Finanzas, permiso pagos_pendientes) ─────────
// El hotel se le DEPOSITA al usuario (ya no se paga con tarjeta corporativa). Finanzas paga el "Día de
// depósito" de Configuración (por omisión Viernes). El corte es automático: en el corte de ese día entran las
// estancias de folios autorizados cuyo hospedaje empieza la semana siguiente (día siguiente al corte + 6 días)
// y, como "Atrasado", las que empiezan el día del corte o antes y siguen sin pagar.
export const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

export type Corte = {
  corte: string; // yyyy-mm-dd, día del corte (último "Día de depósito" ≤ la fecha consultada)
  semana_inicio: string; // día siguiente al corte
  semana_fin: string; // corte + 7
};

/** Corte al que pertenece `fecha`: el último `diaDeposito` (Lunes…Domingo) igual o anterior a `fecha`. */
export function corteDeposito(fecha: string, diaDeposito: string): Corte {
  const objetivo = Math.max(0, DIAS_SEMANA.indexOf(diaDeposito)); // desconocido → Domingo (no debería pasar)
  const d = fechaDe(fecha);
  const atras = (d.getDay() - objetivo + 7) % 7;
  const corte = new Date(d.getFullYear(), d.getMonth(), d.getDate() - atras);
  const mas = (n: number) => isoDe(new Date(corte.getFullYear(), corte.getMonth(), corte.getDate() + n));
  return { corte: isoDe(corte), semana_inicio: mas(1), semana_fin: mas(7) };
}

/** Mismo día de la semana, `semanas` antes (negativo) o después (positivo). */
export function moverSemanas(fecha: string, semanas: number): string {
  const d = fechaDe(fecha);
  return isoDe(new Date(d.getFullYear(), d.getMonth(), d.getDate() + semanas * 7));
}

/**
 * Valida una CLABE interbancaria: 18 dígitos y dígito verificador correcto (ponderaciones 3, 7, 1 sobre los
 * primeros 17 dígitos, estándar de Banxico). Devuelve el mensaje de error o null si es válida.
 */
export function validarClabe(clabe: string): string | null {
  const c = clabe.replace(/\s+/g, "");
  if (!/^\d{18}$/.test(c)) return "La CLABE debe tener exactamente 18 dígitos.";
  const pesos = [3, 7, 1];
  let suma = 0;
  for (let i = 0; i < 17; i++) suma += (Number(c[i]) * pesos[i % 3]) % 10;
  const verificador = (10 - (suma % 10)) % 10;
  if (verificador !== Number(c[17])) return "La CLABE no es válida (el dígito verificador no coincide).";
  return null;
}

/** CLABE enmascarada para listas y bitácora: solo los últimos 4 dígitos. */
export const clabeOculta = (clabe: string | null | undefined) =>
  clabe ? `•••• ${clabe.slice(-4)}` : "";

/** Estancia de hotel por pagar (o pagada) al usuario. */
export type EstanciaPago = {
  estancia_id: string;
  solicitud_id: string; // id interno de la solicitud
  folio: string;
  empresa: string;
  destino: string;
  hotel: string;
  ciudad: string | null;
  tipo_habitacion: TipoHabitacion;
  fecha_inicio: string; // yyyy-mm-dd
  fecha_fin: string;
  noches: number;
  tarifa: number;
  monto: number;
  atrasado: boolean; // empieza el día del corte o antes y sigue sin pagar
};

/** Lo que hay que depositarle a una persona en un corte. */
export type GrupoPago = {
  user_id: string;
  usuario: string;
  correo: string;
  banco: string | null;
  clabe: string | null; // en claro: solo llega a quien tiene pagos_pendientes
  total: number;
  atrasado: boolean;
  estancias: EstanciaPago[];
};

export type PagosPendientes = Corte & {
  dia_deposito: string;
  pagos_desde: string; // configuracion.pagos_hotel_desde (fecha de arranque del pago por depósito)
  hoy: string;
  total: number;
  grupos: GrupoPago[];
};

/** Depósito ya registrado (historial). */
export type DepositoHotel = {
  deposito_id: string;
  user_id: string;
  usuario: string;
  corte: string;
  fecha_pago: string;
  referencia: string;
  notas: string;
  total: number;
  pagado_por: string;
  pagado_at: string; // ISO
  estancias: Omit<EstanciaPago, "atrasado">[];
};

// ───────── Comprobantes (facturas) por par XML + PDF ─────────
// Un concepto con factura se considera comprobado solo cuando el usuario carga el
// **par XML + PDF** juntos; los dos archivos comparten `par_id`, el XML trae el
// total y es el que aplica `monto_aplicado` al renglón. Los vales se comprueban con
// un solo archivo (foto o PDF), sin XML. Un archivo suelto heredado (sin `par_id`)
// queda "Incompleto" y no suma al comprobado.
export type Factura = {
  id: string;
  solicitud_id: string;
  tipo: "XML" | "PDF" | "FOTO";
  fecha: string;
  uuid: string;
  archivo: string;
  total: number;
  status: "Verificado" | "Error" | "Incompleto";
  // Renglón de comprobación (solicitud_id + concepto) al que se aplicó el monto y cuánto se aplicó
  // (permite revertir exacto al eliminar).
  concepto: string | null;
  monto_aplicado: number;
  // El archivo vive en la BD; se abre con `url` (GET /api/facturas/:id/archivo).
  url?: string;
  par_id?: string;
  // Estado ante el SAT al subir el XML; "Pendiente" = el SAT no respondió y falta reverificar.
  sat_estado?: string | null;
};

export function conceptoRequierePar(concepto: string) {
  return concepto !== "Vales";
}

// Agrupa los archivos de un mismo comprobante (par XML+PDF); los sueltos quedan solos.
export function agruparFacturas(fs: Factura[]): Factura[][] {
  const grupos: Factura[][] = [];
  const porPar = new Map<string, Factura[]>();
  for (const f of fs) {
    if (!f.par_id) {
      grupos.push([f]);
      continue;
    }
    let g = porPar.get(f.par_id);
    if (!g) {
      g = [];
      porPar.set(f.par_id, g);
      grupos.push(g);
    }
    g.push(f);
  }
  // XML primero dentro de cada par
  for (const g of grupos) g.sort((a, b) => (a.tipo === "XML" ? -1 : 0) - (b.tipo === "XML" ? -1 : 0));
  return grupos;
}

// La gasolina no se comprueba: ya no genera renglón de comprobación. Se retiran los que
// se hubieran creado (y sus archivos).

export const ESTADOS_MX = [
  "Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas",
  "Chihuahua", "CDMX", "Coahuila", "Colima", "Durango", "Estado de México", "Guanajuato",
  "Guerrero", "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit", "Nuevo León", "Oaxaca",
  "Puebla", "Querétaro", "Quintana Roo", "San Luis Potosí", "Sinaloa", "Sonora", "Tabasco",
  "Tamaulipas", "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas",
];

// ───────── Gasto por concepto (Dashboard y Reportes) ─────────
// Para Administrador, Finanzas y Compras (permiso ver_gasto_por_concepto). Se construye a
// partir de los renglones de comprobación de cada solicitud (concepto + monto solicitado /
// comprobado) y de la gasolina del desglose del destino (la gasolina no se comprueba, así
// que cuenta igual como solicitada y como comprobada). Las solicitudes rechazadas no cuentan.
export type CategoriaGasto =
  | "Hotel"
  | "Transporte foráneo"
  | "Transporte local"
  | "Comida"
  | "Automóvil"
  | "Vales";

// Orden fijo: define el color de cada concepto en las gráficas (nunca se reordena por monto).
export const CATEGORIAS_GASTO: CategoriaGasto[] = [
  "Hotel",
  "Transporte foráneo",
  "Transporte local",
  "Comida",
  "Automóvil",
  "Vales",
];

export type RenglonGasto = {
  solicitud_id: string;
  folio: string;
  user_id: string;
  empresa: string;
  created_at: string; // YYYY-MM-DD
  categoria: CategoriaGasto;
  subconcepto: string; // Avión, Autobús, Uber, Gasolina, Caseta…
  solicitado: number;
  comprobado: number;
};
