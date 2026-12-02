// Alertas por correo del flujo de viáticos: utilidades puras (sin red ni BD) que usan el servidor y las pruebas.

/** Huso horario con el que se decide el día y la hora de la alerta semanal (no depende del servidor). */
export const ZONA_ALERTAS = "America/Mexico_City";

export const DIAS_ALERTA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"] as const;

export type ParteFecha = {
  /** yyyy-mm-dd en hora de México. */
  fecha: string;
  /** 0 = domingo … 6 = sábado. */
  dia: number;
  /** Minutos desde las 00:00 (hora de México). */
  minutos: number;
};

/** Día de la semana, fecha y hora de `ahora` vistos desde la Ciudad de México. */
export function partesMexico(ahora: Date = new Date()): ParteFecha {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_ALERTAS,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const v = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(v("weekday"));
  return {
    fecha: `${v("year")}-${v("month")}-${v("day")}`,
    dia,
    minutos: Number(v("hour")) * 60 + Number(v("minute")),
  };
}

/** "17:00" → minutos desde medianoche; null si no es una hora válida (hh:mm, 00:00–23:59). */
export function minutosDeHora(hora: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hora ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * ¿Toca mandar hoy la alerta semanal de Tesorería? Sí si hoy (hora de México) es el día configurado, ya pasó la hora
 * y aún no se envió este día. Si la API estaba caída a la hora exacta, se envía al volver ese mismo día.
 * `periodo` es la fecha (hora de México) con la que se registra el envío para no repetirlo.
 */
export function debeEnviarTesoreria(
  ahora: Date,
  cfg: { dia: number; hora: string },
  yaEnviadoHoy: boolean,
): { enviar: boolean; periodo: string } {
  const p = partesMexico(ahora);
  const objetivo = minutosDeHora(cfg.hora);
  const enviar = !yaEnviadoHoy && objetivo !== null && p.dia === cfg.dia && p.minutos >= objetivo;
  return { enviar, periodo: p.fecha };
}

const RE_CORREO = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export const esCorreo = (v: string) => RE_CORREO.test(v.trim());

/** Lista de correos escrita con comas, punto y coma o saltos de línea → sin vacíos, en minúsculas y sin repetidos. */
export function listaCorreos(texto: unknown): string[] {
  const partes = String(texto ?? "")
    .split(/[,;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(partes)];
}

/** Los correos de la lista que no tienen forma de correo (para validar lo que captura el administrador). */
export const correosInvalidos = (texto: unknown) => listaCorreos(texto).filter((c) => !esCorreo(c));
