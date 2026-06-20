import type { Reference } from "./types";

/**
 * Génère un fichier RIS à partir des références enrichies.
 *
 * Le format RIS est importable nativement par Zotero (Fichier → Importer)
 * ainsi que par Mendeley, EndNote, etc. Il préserve le type d'item, les
 * auteurs, l'année, le DOI, l'URL et le résumé (abstract).
 *
 * Avantage par rapport à l'envoi direct : aucune clé API ni configuration,
 * fonctionne hors-ligne et avec n'importe quelle bibliothèque (perso ou groupe).
 */

/** Correspondance type Crossref -> type RIS (tag TY). */
function risType(crossrefType?: string): string {
  switch (crossrefType) {
    case "book":
    case "monograph":
      return "BOOK";
    case "book-chapter":
    case "book-section":
      return "CHAP";
    case "proceedings-article":
      return "CONF";
    case "report":
      return "RPRT";
    case "dissertation":
      return "THES";
    case "posted-content": // preprint : pas de type RIS dédié
      return "GEN";
    default:
      return "JOUR";
  }
}

/** Aplati une valeur sur une seule ligne (le RIS est orienté ligne). */
function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function record(ref: Reference): string {
  const lines: string[] = [];
  const add = (tag: string, value?: string) => {
    if (value) lines.push(`${tag}  - ${oneLine(value)}`);
  };

  lines.push(`TY  - ${risType(ref.type)}`);
  add("TI", ref.title || ref.raw.slice(0, 200));

  for (const a of ref.authors || []) {
    const last = a.lastName || "";
    const first = a.firstName || "";
    const name = last ? (first ? `${last}, ${first}` : last) : first;
    add("AU", name);
  }

  add("PY", ref.year);
  add("T2", ref.container); // revue / actes / livre selon le type d'item
  add("DO", ref.doi);
  add("UR", ref.url || (ref.doi ? `https://doi.org/${ref.doi}` : undefined));
  add("AB", ref.abstract);
  if (!ref.matched) add("N1", `Référence non appariée : ${ref.raw}`);

  lines.push("ER  - ");
  return lines.join("\r\n");
}

export function referencesToRIS(refs: Reference[]): string {
  // CRLF + ligne vide entre les enregistrements, conformément au format RIS.
  return refs.map(record).join("\r\n\r\n") + "\r\n";
}
