// Validación de la CLABE interbancaria (18 dígitos) y búsqueda en el texto de la carátula del
// Estado de Cuenta. Puro: lo usan el formulario de Pre-Registro y el servidor.
//
// Estructura: 3 dígitos de banco + 3 de plaza + 11 de cuenta + 1 dígito verificador.
// Dígito verificador: ponderación 3-7-1 sobre los 17 primeros; cada producto mod 10; se suman;
// verificador = (10 − suma mod 10) mod 10.

/** Bancos por código (3 primeros dígitos de la CLABE). Catálogo de las instituciones más comunes. */
export const BANCOS_CLABE: Record<string, string> = {
  "002": "Banamex",
  "006": "Bancomext",
  "009": "Banobras",
  "012": "BBVA México",
  "014": "Santander",
  "019": "Banjército",
  "021": "HSBC",
  "030": "BanBajío",
  "036": "Inbursa",
  "042": "Mifel",
  "044": "Scotiabank",
  "058": "Banregio",
  "059": "Invex",
  "060": "Bansi",
  "062": "Afirme",
  "072": "Banorte",
  "106": "Bank of America",
  "108": "MUFG",
  "110": "JP Morgan",
  "112": "Monex",
  "113": "Ve por Más",
  "127": "Banco Azteca",
  "128": "Autofin",
  "129": "Barclays",
  "130": "Compartamos",
  "132": "Multiva",
  "133": "Actinver",
  "135": "Nafin",
  "136": "Intercam",
  "137": "BanCoppel",
  "138": "ABC Capital",
  "140": "Consubanco",
  "141": "Volkswagen Bank",
  "143": "CIBanco",
  "145": "Banco Base",
  "147": "Bankaool",
  "148": "PagaTodo",
  "150": "Inmobiliario Mexicano",
  "151": "Dondé",
  "152": "Bancrea",
  "154": "Banco Covalto",
  "155": "ICBC",
  "156": "Sabadell",
  "157": "Shinhan",
  "158": "Mizuho",
  "159": "Bank of China",
  "160": "Banco S3",
  "166": "Banco del Bienestar",
  "167": "Hey Banco",
  "168": "Hipotecaria Federal",
  "600": "Monex Casa de Bolsa",
  "601": "GBM",
  "616": "Finamex",
  "617": "Valmex",
  "638": "Nu México",
  "646": "STP",
  "699": "Fondeadora",
  "706": "Arcus",
  "710": "NVIO",
  "722": "Mercado Pago",
  "728": "Spin by OXXO",
};

export type ResultadoClabe =
  | { ok: true; clabe: string; bancoCodigo: string; banco: string | null }
  | { ok: false; error: string };

/** Deja solo los dígitos (el usuario puede capturar con espacios o guiones). */
export function normalizarClabe(clabe: string): string {
  return (clabe ?? "").replace(/\D/g, "");
}

/** Dígito verificador de los primeros 17 dígitos. */
export function digitoVerificadorClabe(primeros17: string): number {
  const pesos = [3, 7, 1];
  let suma = 0;
  for (let i = 0; i < 17; i++) suma += (Number(primeros17[i]) * pesos[i % 3]) % 10;
  return (10 - (suma % 10)) % 10;
}

/**
 * Valida formato y dígito verificador. `banco` es `null` cuando el código no está en el catálogo
 * (la CLABE puede ser válida; en ese caso el empleado captura el banco a mano).
 */
export function validarClabe(entrada: string): ResultadoClabe {
  const original = (entrada ?? "").trim();
  if (!original) return { ok: false, error: "Captura tu CLABE interbancaria." };
  if (/[^\d\s-]/.test(original)) return { ok: false, error: "La CLABE solo puede contener números." };
  const clabe = normalizarClabe(original);
  if (clabe.length !== 18) {
    return { ok: false, error: `La CLABE debe tener 18 dígitos (capturaste ${clabe.length}).` };
  }
  if (digitoVerificadorClabe(clabe.slice(0, 17)) !== Number(clabe[17])) {
    return { ok: false, error: "La CLABE no es válida: el dígito verificador no coincide. Revisa que esté bien capturada." };
  }
  const bancoCodigo = clabe.slice(0, 3);
  return { ok: true, clabe, bancoCodigo, banco: BANCOS_CLABE[bancoCodigo] ?? null };
}

/** ¿La CLABE aparece en el texto? Ignora espacios, guiones y cualquier separador entre dígitos. */
export function clabeEnTexto(texto: string, clabe: string): boolean {
  const c = normalizarClabe(clabe);
  if (c.length !== 18) return false;
  return normalizarClabe(texto).includes(c);
}

/** Resultado de comparar la CLABE capturada contra la carátula. */
export type ClabeEnCaratula = "coincide" | "no_encontrada" | "no_verificable";

export const ETIQUETA_CLABE_EN_CARATULA: Record<ClabeEnCaratula, string> = {
  coincide: "Coincide con la carátula",
  no_encontrada: "No encontrada en el PDF",
  no_verificable: "Verificar a mano",
};

/** Carátula: formatos y tamaño permitidos. */
export const CARATULA_MAX_BYTES = 5 * 1024 * 1024;
export const CARATULA_EXTENSIONES = ["pdf", "jpg", "jpeg", "png"] as const;
