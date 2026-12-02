// Carátula del Estado de Cuenta del Pre-Registro: tipo real del archivo y comparación de la CLABE
// con el texto del PDF. Las imágenes y los PDF escaneados (sin texto) los revisa el administrador.
import { extractText } from "unpdf";

import {
  CARATULA_EXTENSIONES,
  CARATULA_MAX_BYTES,
  clabeEnTexto,
  type ClabeEnCaratula,
} from "../../src/lib/clabe.ts";
import { bad } from "../http.ts";

type Tipo = { mime: "application/pdf" | "image/jpeg" | "image/png"; esPdf: boolean };

/** Tipo por firma de bytes (no se confía en la extensión ni en el mime que manda el navegador). */
function tipoPorFirma(b: Buffer): Tipo | null {
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", esPdf: true };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", esPdf: false };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: "image/png", esPdf: false };
  }
  return null;
}

const MSG_FORMATO = "La carátula debe ser un archivo PDF, JPG o PNG.";

/** Valida el archivo y lo compara con la CLABE. Lanza 400 con mensaje en español si no sirve. */
export async function revisarCaratula(
  archivo: { originalname: string; buffer: Buffer; size: number } | undefined,
  clabe: string,
): Promise<{ mime: string; clabeEnCaratula: ClabeEnCaratula }> {
  if (!archivo || archivo.size === 0) {
    throw bad("Adjunta la carátula de tu Estado de Cuenta (PDF, JPG o PNG).");
  }
  if (archivo.size > CARATULA_MAX_BYTES) throw bad("La carátula no debe pesar más de 5 MB.");
  const ext = archivo.originalname.split(".").pop()?.toLowerCase() ?? "";
  if (!(CARATULA_EXTENSIONES as readonly string[]).includes(ext)) throw bad(MSG_FORMATO);
  const tipo = tipoPorFirma(archivo.buffer);
  if (!tipo || tipo.esPdf !== (ext === "pdf")) throw bad(MSG_FORMATO);
  if (!tipo.esPdf) return { mime: tipo.mime, clabeEnCaratula: "no_verificable" };

  let texto: string;
  try {
    texto = (await extractText(new Uint8Array(archivo.buffer), { mergePages: true })).text;
  } catch (e) {
    if ((e as { name?: string })?.name === "PasswordException") {
      throw bad(
        "El PDF de la carátula está protegido con contraseña. Descárgalo sin contraseña o sube una foto de la carátula.",
      );
    }
    throw bad("No se pudo leer el PDF de la carátula; puede estar dañado. Intenta con otro archivo o una foto.");
  }
  // Sin texto (PDF escaneado) no se puede comparar: lo revisa el administrador.
  if (!/\d/.test(texto)) return { mime: tipo.mime, clabeEnCaratula: "no_verificable" };
  return { mime: tipo.mime, clabeEnCaratula: clabeEnTexto(texto, clabe) ? "coincide" : "no_encontrada" };
}
