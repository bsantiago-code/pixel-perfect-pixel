// Cliente del servicio de SAP para contabilizar el asiento de un viaje.
// El contrato real del servicio aún no está definido: aquí queda una interfaz mínima (POST JSON) detrás de la que se
// conectará después. Nunca lanza: devuelve { ok: false, error } con un mensaje en español.
//   SAP_URL        base del servicio (p. ej. https://sap.cklass.net/api). Sin ella:
//                    · modo "simulado" → responde éxito sin salir de la red (documento SIM-<referencia>);
//                    · modo "real"     → error "no configurado".
//   SAP_TOKEN      (opcional) se manda como Bearer.
//   SAP_TIMEOUT_MS (opcional) tiempo máximo de espera; 15 s por omisión.
// La referencia (folio sin "#") viaja también como Idempotency-Key para que SAP no contabilice dos veces.
import type { PayloadSap } from "../../src/lib/sap.ts";
import { ENDPOINTS_SAP, urlEndpoint } from "../../src/lib/sap-endpoints.ts";

export type ModoSap = "simulado" | "real";

export type ResultadoSap =
  | { ok: true; documento: string; respuesta: unknown }
  | { ok: false; error: string };

const timeoutMs = () => Number(process.env.SAP_TIMEOUT_MS) || 15000;

function cabeceras(referencia: string): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", "Idempotency-Key": referencia };
  if (process.env.SAP_TOKEN) h.Authorization = `Bearer ${process.env.SAP_TOKEN}`;
  return h;
}

async function post(ruta: string, referencia: string, cuerpo: unknown): Promise<ResultadoSap> {
  const base = process.env.SAP_URL!.replace(/\/+$/, "");
  try {
    const resp = await fetch(`${base}${ruta}`, {
      method: "POST",
      headers: cabeceras(referencia),
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(timeoutMs()),
    });
    let datos: Record<string, unknown> = {};
    try {
      datos = (await resp.json()) as Record<string, unknown>;
    } catch {
      /* respuesta sin JSON */
    }
    const documento = datos.documento ?? datos.documentoSap ?? datos.document;
    if (resp.ok && documento) return { ok: true, documento: String(documento), respuesta: datos };
    const detalle = String(datos.error ?? datos.mensaje ?? datos.message ?? "").trim();
    return { ok: false, error: detalle || `SAP respondió HTTP ${resp.status} sin número de documento.` };
  } catch (e) {
    const nombre = e instanceof Error ? e.name : "";
    console.error("Envío a SAP sin respuesta:", e instanceof Error ? e.message : e);
    return {
      ok: false,
      error: nombre === "TimeoutError" ? "SAP no respondió a tiempo." : "No se pudo comunicar con SAP.",
    };
  }
}

export async function contabilizarEnSap(payload: PayloadSap, modo: ModoSap): Promise<ResultadoSap> {
  if (!process.env.SAP_URL) {
    if (modo === "simulado") {
      return { ok: true, documento: `SIM-${payload.referencia}`, respuesta: { simulado: true } };
    }
    return { ok: false, error: "El servicio de SAP no está configurado (falta SAP_URL en el servidor)." };
  }
  return post("/contabilizar", payload.referencia, payload);
}

/** Punto de integración para la cancelación (la desarrolla otra persona): hoy solo manda la petición. */
export async function cancelarEnSap(referencia: string, documento: string, modo: ModoSap): Promise<ResultadoSap> {
  if (!process.env.SAP_URL) {
    if (modo === "simulado") return { ok: true, documento, respuesta: { simulado: true, cancelado: true } };
    return { ok: false, error: "El servicio de SAP no está configurado (falta SAP_URL en el servidor)." };
  }
  return post("/cancelar", referencia, { referencia, documento });
}

// ───────── Servicios OData de SAP (PreAlta, Anticipos): credenciales y token ─────────
// La URL base y las rutas de los servicios se capturan en Configuración (sap_url_base, sap_ep_*). Las CREDENCIALES no
// van a la base de datos: salen del entorno (.env.local → SAP_USUARIO / SAP_PASSWORD) y nunca se mandan al navegador.
// Para escribir (POST) en un servicio OData SAP primero hay que pedir un token CSRF con un GET al mismo endpoint y la
// cabecera `X-CSRF-Token: Fetch`; SAP lo devuelve en la cabecera `x-csrf-token` junto con cookies de sesión que deben
// acompañar el POST.

export function credencialesSap(): { usuario: string; password: string } | null {
  const usuario = (process.env.SAP_USUARIO ?? "").trim();
  const password = process.env.SAP_PASSWORD ?? "";
  return usuario && password ? { usuario, password } : null;
}

export type ResultadoToken =
  | { ok: true; status: number; token: string; cookies: string[] }
  | { ok: false; status?: number; error: string };

const CODIGOS_CERTIFICADO = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/** Mensaje en español para un error de red al hablar con SAP (sin datos sensibles). */
export function errorRedSap(e: unknown): string {
  const err = e as { name?: string; code?: string; cause?: { code?: string } };
  const code = err?.cause?.code ?? err?.code ?? "";
  if (err?.name === "TimeoutError" || err?.name === "AbortError" || code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") {
    return "SAP no respondió a tiempo.";
  }
  if (CODIGOS_CERTIFICADO.has(code)) {
    return "El certificado del servidor SAP no es de confianza para este equipo. Instala la CA de Cklass o apunta NODE_EXTRA_CA_CERTS a su certificado.";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "No se encontró el servidor de SAP (revisa la URL base o el DNS/VPN).";
  if (code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENETUNREACH" || code === "ECONNRESET") {
    return "No se pudo comunicar con SAP (¿VPN o red interna?).";
  }
  return "No se pudo comunicar con SAP.";
}

const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Las credenciales de SAP solo se mandan a servidores de la lista `SAP_HOSTS_PERMITIDOS` del .env (hosts separados por
 * coma, `host` o `host:puerto`) y por https; así quien edite la URL en Configuración no puede desviarlas a otro servidor.
 * Sin lista no se permite ninguno. Para pruebas, `http:` solo se acepta en localhost/127.0.0.1 si también están listados.
 * Devuelve el motivo en español, o null si el destino es válido.
 */
export function validarDestinoSap(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "La URL de SAP no es válida.";
  }
  const permitidos = (process.env.SAP_HOSTS_PERMITIDOS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (!permitidos.length) {
    return "No hay servidores de SAP permitidos: define SAP_HOSTS_PERMITIDOS en el .env del servidor.";
  }
  const local = HOSTS_LOCALES.has(u.hostname.toLowerCase());
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return "La URL de SAP debe usar https://.";
  if (u.username || u.password) return "La URL de SAP no debe incluir usuario ni contraseña.";
  const host = u.hostname.toLowerCase();
  if (!permitidos.includes(host) && !permitidos.includes(u.host.toLowerCase())) {
    return `El servidor ${u.host} no está en la lista de servidores de SAP permitidos (SAP_HOSTS_PERMITIDOS).`;
  }
  return null;
}

/** GET de token CSRF al endpoint (OData). Nunca lanza: devuelve el motivo en español. */
export async function obtenerToken(url: string): Promise<ResultadoToken> {
  const cred = credencialesSap();
  if (!cred) return { ok: false, error: "Faltan SAP_USUARIO y SAP_PASSWORD en el .env del servidor." };
  const rechazo = validarDestinoSap(url);
  if (rechazo) return { ok: false, error: rechazo };
  try {
    const resp = await fetch(url, {
      method: "GET",
      redirect: "error", // nunca seguir una redirección con las credenciales
      headers: {
        Authorization: `Basic ${Buffer.from(`${cred.usuario}:${cred.password}`).toString("base64")}`,
        "X-CSRF-Token": "Fetch",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs()),
    });
    // El cuerpo no se usa; se descarta para liberar la conexión.
    await resp.arrayBuffer().catch(() => undefined);
    if (resp.status === 401) return { ok: false, status: 401, error: "SAP rechazó el usuario o la contraseña (revisa SAP_USUARIO y SAP_PASSWORD en el .env)." };
    if (resp.status === 403) return { ok: false, status: 403, error: "El usuario de SAP no tiene autorización para este servicio." };
    if (resp.status === 404) return { ok: false, status: 404, error: "SAP no encontró el servicio (revisa la ruta o la URL base)." };
    if (!resp.ok) return { ok: false, status: resp.status, error: `SAP respondió HTTP ${resp.status}.` };
    const token = resp.headers.get("x-csrf-token") ?? "";
    if (!token || /^required$/i.test(token)) {
      return { ok: false, status: resp.status, error: "SAP respondió sin token CSRF (el servicio no devolvió x-csrf-token)." };
    }
    const cookies = (resp.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]);
    return { ok: true, status: resp.status, token, cookies };
  } catch (e) {
    console.error("Token SAP sin respuesta:", e instanceof Error ? e.message : e);
    return { ok: false, error: errorRedSap(e) };
  }
}

export type ResultadoServicioSap = {
  clave: string;
  etiqueta: string;
  tipoDocumento?: string;
  url: string;
  ok: boolean;
  status?: number;
  /** true si SAP devolvió token (el token en sí nunca sale del servidor). */
  token: boolean;
  ms: number;
  error?: string;
};

/** Prueba cada servicio configurado pidiendo su token. Solo lectura; no devuelve el token ni las credenciales. */
export async function probarServiciosSap(cfg: Record<string, unknown>): Promise<ResultadoServicioSap[]> {
  const base = typeof cfg.sap_url_base === "string" ? cfg.sap_url_base : "";
  return Promise.all(
    ENDPOINTS_SAP.map(async (e): Promise<ResultadoServicioSap> => {
      const url = urlEndpoint(base, cfg[e.config]);
      const comun = { clave: e.clave, etiqueta: e.etiqueta, tipoDocumento: e.tipoDocumento, url };
      if (!url) return { ...comun, ok: false, token: false, ms: 0, error: "Falta la URL base o la ruta de este servicio." };
      const t0 = Date.now();
      const r = await obtenerToken(url);
      return { ...comun, ok: r.ok, status: r.status, token: r.ok, ms: Date.now() - t0, error: r.ok ? undefined : r.error };
    }),
  );
}
