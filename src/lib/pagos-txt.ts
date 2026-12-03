// TXT de pago masivo de Pagos pendientes. Es PURO (sin navegador ni BD) y todo el formato vive en el descriptor
// `LAYOUT_PAGOS_TXT`: cuando llegue el layout real del banco se cambia ese objeto (columnas, separador, anchos, relleno,
// fin de línea, encabezado) y no hace falta tocar la pantalla. Las líneas salen de `PagoTxt`, un formato genérico para
// que más adelante los reembolsos de comprobación entren al mismo archivo.
//
// ⚠ El layout actual es PROVISIONAL (supuesto): no debe enviarse al banco hasta confirmarlo.
import { validarClabe, type GrupoPago } from "./store.ts";

/** Una línea de pago: a quién, a qué cuenta y cuánto. */
export type PagoTxt = {
  clabe: string;
  beneficiario: string;
  importe: number;
  referencia: string;
  concepto: string;
  banco?: string;
};

export type CampoTxt = "clabe" | "beneficiario" | "importe" | "referencia" | "concepto" | "banco";

export type ColumnaTxt = {
  campo: CampoTxt;
  /** Título (solo si el layout lleva encabezado). */
  titulo?: string;
  /** Ancho máximo: se trunca. Con `relleno` también es el ancho fijo. */
  ancho?: number;
  /** Carácter de relleno hasta `ancho` (ancho fijo). Sin él la columna no se rellena. */
  relleno?: string;
  alinear?: "izq" | "der";
};

export type LayoutTxt = {
  nombre: string;
  /** true mientras el formato sea un supuesto (aviso en pantalla). */
  provisional: boolean;
  separador: string;
  finLinea: string;
  encabezado: boolean;
  columnas: ColumnaTxt[];
};

/** Layout provisional: una línea por persona, delimitada por "|", sin encabezado, texto sin acentos y en mayúsculas. */
export const LAYOUT_PAGOS_TXT: LayoutTxt = {
  nombre: "Provisional (delimitado por |)",
  provisional: true,
  separador: "|",
  finLinea: "\r\n",
  encabezado: false,
  columnas: [
    { campo: "clabe", titulo: "CLABE", ancho: 18 },
    { campo: "beneficiario", titulo: "BENEFICIARIO", ancho: 40 },
    { campo: "importe", titulo: "IMPORTE", ancho: 15 },
    { campo: "referencia", titulo: "REFERENCIA", ancho: 20 },
    { campo: "concepto", titulo: "CONCEPTO", ancho: 60 },
  ],
};

export type PagoOmitido = { beneficiario: string; motivo: string };

export type ResultadoTxt = {
  contenido: string;
  /** Líneas de pago incluidas (sin contar el encabezado). */
  lineas: number;
  /** Suma de los importes incluidos. */
  total: number;
  /** Personas que no entraron al archivo y por qué. */
  omitidos: PagoOmitido[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Texto apto para un TXT bancario: MAYÚSCULAS, sin acentos (Ñ → N), sin "|" ni saltos de línea, solo ASCII imprimible. */
export function limpiarTexto(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[|\r\n\t]+/g, " ")
    .replace(/[^A-Z0-9 .,/&()\-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Importe con 2 decimales, punto decimal y sin separador de miles: 1234.5 → "1234.50". */
export function formatearImporte(n: number): string {
  return r2(n).toFixed(2);
}

function celda(valor: string, col: ColumnaTxt): string {
  let t = col.ancho ? valor.slice(0, col.ancho) : valor;
  if (col.ancho && col.relleno !== undefined) {
    t = col.alinear === "der" ? t.padStart(col.ancho, col.relleno) : t.padEnd(col.ancho, col.relleno);
  }
  return t;
}

/**
 * Arma el TXT. Omite (sin lanzar errores) a quien no tenga CLABE válida o importe mayor a cero y lo devuelve en
 * `omitidos`. El orden de las líneas es el de `pagos`.
 */
export function generarTxtPagos(pagos: PagoTxt[], layout: LayoutTxt = LAYOUT_PAGOS_TXT): ResultadoTxt {
  const omitidos: PagoOmitido[] = [];
  const lineas: string[] = [];
  let total = 0;
  for (const p of pagos) {
    const clabe = String(p.clabe ?? "").replace(/\s+/g, "");
    const beneficiario = limpiarTexto(p.beneficiario);
    if (!clabe) {
      omitidos.push({ beneficiario: p.beneficiario, motivo: "no tiene CLABE capturada" });
      continue;
    }
    const errClabe = validarClabe(clabe);
    if (errClabe) {
      omitidos.push({ beneficiario: p.beneficiario, motivo: `CLABE no válida (${errClabe.replace(/\.$/, "")})` });
      continue;
    }
    if (!(r2(p.importe) > 0)) {
      omitidos.push({ beneficiario: p.beneficiario, motivo: "el importe es cero" });
      continue;
    }
    const valores: Record<CampoTxt, string> = {
      clabe,
      beneficiario,
      importe: formatearImporte(p.importe),
      referencia: limpiarTexto(p.referencia),
      concepto: limpiarTexto(p.concepto),
      banco: limpiarTexto(p.banco ?? ""),
    };
    lineas.push(layout.columnas.map((c) => celda(valores[c.campo], c)).join(layout.separador));
    total = r2(total + p.importe);
  }
  const cab = layout.encabezado ? [layout.columnas.map((c) => celda(limpiarTexto(c.titulo ?? c.campo), c)).join(layout.separador)] : [];
  const todas = [...cab, ...lineas];
  return {
    contenido: todas.length ? todas.join(layout.finLinea) + layout.finLinea : "",
    lineas: lineas.length,
    total,
    omitidos,
  };
}

/**
 * Pagos del corte: UNA línea por persona (el depósito es por persona), con referencia `HOTEL AAAAMMDD` y los folios
 * del corte en el concepto. `corte` = fecha ISO del corte (aaaa-mm-dd).
 */
export function gruposAPagos(grupos: GrupoPago[], corte: string): PagoTxt[] {
  return grupos.map((g) => {
    const folios = [...new Set(g.estancias.map((e) => e.folio.replace(/^#/, "")))];
    return {
      clabe: g.clabe ?? "",
      beneficiario: g.usuario,
      importe: g.total,
      referencia: `HOTEL ${corte.replace(/-/g, "")}`,
      concepto: `HOSPEDAJE FOLIOS ${folios.join(" ")}`,
      banco: g.banco ?? "",
    };
  });
}
