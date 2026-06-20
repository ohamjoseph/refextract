import type { Reference } from "./types";

const MAILTO = process.env.CONTACT_EMAIL || "anonymous@example.com";
const UA = `RefExtractToZotero/1.0 (mailto:${MAILTO})`;

/** Convertit l'index inversé OpenAlex en texte d'abstract lisible. */
function invertedIndexToText(idx: Record<string, number[]> | null | undefined): string {
  if (!idx) return "";
  const words: string[] = [];
  for (const [word, positions] of Object.entries(idx)) {
    for (const p of positions) words[p] = word;
  }
  return words.join(" ").replace(/\s+/g, " ").trim();
}

/** Retire les balises JATS/XML que Crossref renvoie parfois dans `abstract`. */
function stripJats(s?: string): string {
  if (!s) return "";
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

async function openAlexAbstract(doi: string): Promise<string> {
  try {
    const r = await fetch(
      `https://api.openalex.org/works/doi:${encodeURIComponent(doi)}?mailto=${MAILTO}`,
      { headers: { "User-Agent": UA } }
    );
    if (!r.ok) return "";
    const w = await r.json();
    return invertedIndexToText(w.abstract_inverted_index);
  } catch {
    return "";
  }
}

/** Minuscule, sans accents, sans ponctuation : pour comparer titre ↔ texte brut. */
function normalizeAlnum(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

function titleTokens(s: string): string[] {
  return [
    ...new Set(
      s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length > 3)
    ),
  ];
}

/**
 * Garde-fou anti-faux-positifs Crossref. Crossref renvoie TOUJOURS un "meilleur"
 * résultat, même pour une entrée parasite : sans contrôle, on afficherait un
 * article absent du document. On n'accepte le match que si le titre proposé est
 * réellement contenu dans la référence citée.
 *
 *  - recouvrement : ≥ 60 % des mots significatifs du titre apparaissent dans le
 *    texte brut (recherche par sous-chaîne, robuste aux césures recollées du PDF,
 *    ex. "sequencelevel" contient "sequence" et "level") ;
 *  - cohérence d'année : si le titre Crossref a une année et qu'aucune année du
 *    texte brut ne correspond (± 1), on rejette.
 */
function isPlausibleMatch(raw: string, title?: string, year?: string): boolean {
  if (!title) return false;
  const tokens = titleTokens(title);
  if (tokens.length === 0) return false;

  const rawNorm = normalizeAlnum(raw);
  const hits = tokens.filter((t) => rawNorm.includes(t)).length;
  if (hits / tokens.length < 0.6) return false;

  if (year) {
    const rawYears = raw.match(/(?:18|19|20)\d{2}/g) || [];
    if (rawYears.length && !rawYears.some((y) => Math.abs(+y - +year) <= 1)) return false;
  }
  return true;
}

/** Recherche bibliographique floue sur Crossref + récupération de l'abstract. */
export async function enrichReference(raw: string, id: string): Promise<Reference> {
  try {
    const url =
      "https://api.crossref.org/works?rows=1&select=DOI,title,author,issued,abstract,container-title,type,URL&query.bibliographic=" +
      encodeURIComponent(raw);
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (!r.ok) return { id, raw, matched: false };

    const data = await r.json();
    const item = data?.message?.items?.[0];
    if (!item) return { id, raw, matched: false };

    const doi: string | undefined = item.DOI;
    const title: string | undefined = Array.isArray(item.title) ? item.title[0] : item.title;
    const year =
      item.issued?.["date-parts"]?.[0]?.[0] != null
        ? String(item.issued["date-parts"][0][0])
        : undefined;

    // Crossref renvoie toujours un résultat : on l'écarte s'il ne correspond pas
    // vraiment à la référence citée (sinon on afficherait un article absent du
    // document). On conserve alors le texte brut (matched: false).
    if (!isPlausibleMatch(raw, title, year)) return { id, raw, matched: false };

    const authors = (item.author || []).map((a: any) => ({
      firstName: a.given,
      lastName: a.family || a.name,
    }));
    const container = Array.isArray(item["container-title"])
      ? item["container-title"][0]
      : item["container-title"];

    let abstract = stripJats(item.abstract);
    if (!abstract && doi) abstract = await openAlexAbstract(doi);

    return {
      id,
      raw,
      matched: true,
      title,
      authors,
      year,
      doi,
      url: item.URL,
      abstract,
      container,
      type: item.type,
    };
  } catch {
    return { id, raw, matched: false };
  }
}

/** Enrichit une liste de références avec une concurrence limitée. */
export async function enrichAll(rawRefs: string[], concurrency = 5): Promise<Reference[]> {
  const results: Reference[] = new Array(rawRefs.length);
  let cursor = 0;

  async function worker() {
    while (cursor < rawRefs.length) {
      const i = cursor++;
      results[i] = await enrichReference(rawRefs[i], `ref-${i}`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, rawRefs.length) }, worker));
  return results;
}
