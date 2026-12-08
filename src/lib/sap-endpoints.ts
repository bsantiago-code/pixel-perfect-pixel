// Endpoints de los servicios OData de SAP que consume el portal. Todo es puro (sin red ni navegador): lo usan el servidor
// (validación y prueba de conexión), la pantalla de Configuración (URL completa de ejemplo) y las pruebas.
// En pruebas apuntan al QAS; para producción basta cambiar la URL base en Configuración.

export type ClaveEndpointSap = "prealta" | "anticipo_efectivo" | "anticipo_tarjetas" | "anticipo_proveedor";

export type EndpointSap = {
  clave: ClaveEndpointSap;
  /** Clave de `configuracion` donde se guarda la ruta. */
  config: `sap_ep_${ClaveEndpointSap}`;
  etiqueta: string;
  /** Tipo de documento SAP (anticipos). */
  tipoDocumento?: string;
  /** Ruta por omisión (relativa a la URL base). */
  porOmision: string;
};

export const SAP_URL_BASE_QAS = "https://eccqas02.cklass.proatech.mx:44300/sap/opu/odata/sap";

export const ENDPOINTS_SAP: EndpointSap[] = [
  { clave: "prealta", config: "sap_ep_prealta", etiqueta: "PreAlta", porOmision: "ZOD_PORTAL_VG_SRV/EPreAltaSet" },
  {
    clave: "anticipo_efectivo",
    config: "sap_ep_anticipo_efectivo",
    etiqueta: "Anticipo en efectivo",
    tipoDocumento: "KG",
    porOmision: "ZOD_PVG_ANTICIPO_SRV/EAnticipoSet",
  },
  {
    clave: "anticipo_tarjetas",
    config: "sap_ep_anticipo_tarjetas",
    etiqueta: "Anticipo con tarjetas",
    tipoDocumento: "KZ",
    porOmision: "ZOD_PVG_ANTICIPO_SRV/EAnticipoSet",
  },
  {
    clave: "anticipo_proveedor",
    config: "sap_ep_anticipo_proveedor",
    etiqueta: "Anticipo proveedor",
    porOmision: "ZOD_PVG_ANTICIPO_PROV_SRV/EAnticipo_ProvSet",
  },
];

export const CLAVES_CONFIG_SAP_ENDPOINTS = ["sap_url_base", ...ENDPOINTS_SAP.map((e) => e.config)] as const;

const RE_HTTP = /^https?:\/\/[^\s/?#]+[^\s]*$/i;

/** URL base: http(s), sin espacios y sin "/" final. Devuelve el mensaje de error o la URL normalizada. */
export function normalizarBaseSap(v: unknown): { ok: true; valor: string } | { ok: false; error: string } {
  const t = String(v ?? "").trim().replace(/\/+$/, "");
  if (!t) return { ok: false, error: "Captura la URL base de SAP." };
  if (!RE_HTTP.test(t)) return { ok: false, error: "La URL base de SAP debe empezar con http:// o https:// y no llevar espacios." };
  return { ok: true, valor: t };
}

/** Endpoint: ruta relativa a la URL base (sin "/" inicial) o URL completa http(s); sin espacios, hasta 300 caracteres. */
export function normalizarEndpointSap(v: unknown): { ok: true; valor: string } | { ok: false; error: string } {
  const t = String(v ?? "").trim();
  if (!t) return { ok: false, error: "Captura la ruta del servicio." };
  if (t.length > 300) return { ok: false, error: "La ruta del servicio es demasiado larga (máximo 300 caracteres)." };
  if (/\s/.test(t)) return { ok: false, error: "La ruta del servicio no puede llevar espacios." };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
    return RE_HTTP.test(t) ? { ok: true, valor: t } : { ok: false, error: "La URL del servicio debe empezar con http:// o https://." };
  }
  return { ok: true, valor: t.replace(/^\/+/, "") };
}

/** URL completa de un servicio: la propia ruta si ya es una URL; si no, URL base + "/" + ruta. Vacío si falta algo. */
export function urlEndpoint(base: unknown, ruta: unknown): string {
  const r = String(ruta ?? "").trim();
  if (!r) return "";
  if (/^https?:\/\//i.test(r)) return r;
  const b = String(base ?? "").trim().replace(/\/+$/, "");
  return b ? `${b}/${r.replace(/^\/+/, "")}` : "";
}
