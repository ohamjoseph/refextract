/**
 * Découpe le texte brut d'un article en chaînes de références individuelles,
 * SANS LLM. L'objectif est d'être fiable sur la grande majorité des PDF
 * (l'extraction LLM ne reste qu'un bonus optionnel).
 *
 * Pipeline :
 *  1. Localiser la section bibliographique (dernier titre "References"...).
 *  2. Pré-nettoyer : recoller les mots coupés par césure, retirer les numéros
 *     de page isolés, normaliser les espaces.
 *  3. Découper, dans l'ordre de fiabilité décroissante :
 *       a. marqueurs numérotés [1] / (1) / 1.  validés par une SUITE croissante
 *          (1, 2, 3...) — robuste même quand le texte est aplati sans retours
 *          à la ligne, et insensible aux numéros de citation parasites ;
 *       b. bibliographies auteur-date (coupe après l'année, ou sur un nouvel
 *          auteur "Nom, X.") ;
 *       c. repli par lignes longues contenant une année.
 */

const HEADINGS =
  "references and notes|reference list|references|bibliographie|bibliography|références|works cited|literature cited";

// Titre de section bibliographique.
//
// IMPORTANT : beaucoup d'extracteurs PDF (dont `unpdf` en `mergePages`) renvoient
// le texte APLATI en une seule ligne, sans aucun "\n". On ne peut donc pas exiger
// un retour à la ligne autour du titre. On le repère comme un MOT isolé (\b),
// précédé d'un début de texte / saut de ligne / fin de phrase / espace, et suivi
// de ce qui ressemble au début d'une référence (capitale, chiffre, "[", ou "\n").
// Le dernier titre rencontré dans le document est retenu (cf. locateReferenceSection).
const HEADING_RE = new RegExp(
  `(?:^|\\n|\\.\\s|\\s)(?:${HEADINGS})\\b[ \\t]*:?[ \\t]*(?=\\n|\\[|\\(?\\d|[A-ZÀ-Ý])`,
  "gi"
);

// Sections qui suivent parfois la bibliographie et qu'il faut couper.
const TRAILING_RE =
  /(?:^|\n)[^\S\n]*(appendix|appendices|supplementary|supporting information|author biographies|about the authors)\b/i;

function clean(s: string): string {
  return s
    .replace(/^[\s.\)\]]+/, "") // ponctuation de marqueur résiduelle en tête
    .replace(/\s+/g, " ")
    .trim();
}

/** Recolle les césures, supprime les numéros de page isolés. */
function preprocess(fullText: string): string {
  return fullText
    .replace(/\r/g, "")
    // Césure de fin de ligne. Gère le texte avec retours à la ligne
    // ("évolu-\ntion") ET le texte aplati en une ligne ("évolu- tion") :
    // un trait d'union suivi d'un saut de ligne OU d'espaces puis d'une
    // minuscule => mot recollé ("évolution"). Les composés réels
    // ("Tie-Yan", "on-the-fly") n'ont pas d'espace et sont préservés.
    .replace(/([A-Za-zÀ-ÿ])-(?:\n[^\S\n]*|[^\S\n]+)([a-zà-ÿ])/g, "$1$2")
    // lignes ne contenant qu'un numéro de page
    .replace(/\n[^\S\n]*\d{1,4}[^\S\n]*\n/g, "\n");
}

export function locateReferenceSection(fullText: string): string {
  const text = preprocess(fullText);

  let start = -1;
  for (const m of text.matchAll(HEADING_RE)) {
    start = (m.index ?? 0) + m[0].length;
  }
  let section = start >= 0 ? text.slice(start) : text;

  // Couper une éventuelle annexe située après la bibliographie.
  const tail = section.match(TRAILING_RE);
  if (tail && tail.index! > 200) section = section.slice(0, tail.index);

  return section;
}

interface Marker {
  n: number;
  idx: number;
  len: number;
}

/**
 * À partir de tous les marqueurs trouvés (en ordre d'apparition), reconstruit
 * la plus longue suite consécutive 1,2,3,... en ignorant les marqueurs parasites
 * (ex. "[12]" cité au milieu d'une référence).
 */
function consecutiveChain(matches: Marker[]): Marker[] {
  if (matches.length === 0) return [];
  let startPos = matches.findIndex((m) => m.n === 1);
  if (startPos === -1) startPos = 0;

  const chain = [matches[startPos]];
  let expect = matches[startPos].n + 1;
  for (let i = startPos + 1; i < matches.length; i++) {
    if (matches[i].n === expect) {
      chain.push(matches[i]);
      expect++;
    }
  }
  return chain;
}

function splitByMarkers(text: string, re: RegExp): string[] | null {
  const matches: Marker[] = [];
  for (const m of text.matchAll(re)) {
    matches.push({ n: parseInt(m[1], 10), idx: m.index ?? 0, len: m[0].length });
  }
  const chain = consecutiveChain(matches);
  if (chain.length < 3) return null;

  const refs: string[] = [];
  for (let i = 0; i < chain.length; i++) {
    const from = chain[i].idx + chain[i].len;
    const to = i + 1 < chain.length ? chain[i + 1].idx : text.length;
    refs.push(clean(text.slice(from, to)));
  }
  return refs.filter((r) => r.length > 15);
}

function extractNumbered(refsText: string): string[] | null {
  // [1] et (1) fonctionnent même sur du texte aplati (pas besoin de \n).
  const bracket = splitByMarkers(refsText, /\[(\d{1,3})\]/g);
  if (bracket) return bracket;

  const paren = splitByMarkers(refsText, /\((\d{1,3})\)/g);
  if (paren) return paren;

  // "1." en début de ligne (ancré pour éviter les faux positifs en pleine phrase).
  const dot = splitByMarkers(refsText, /(?:^|\n)[^\S\n]*(\d{1,3})\.[^\S\n]+/g);
  if (dot) return dot;

  return null;
}

// Coupe au début d'un nouveau bloc d'auteurs : après une fin de phrase ("." ou
// ")") vient un nom propre ("Prénom Nom" ou "Nom, X.Y"). Conçu pour le style
// très répandu "Auteurs. Année. Titre. Lieu." où l'année est AU MILIEU.
//   - on n'ouvre PAS une référence après une simple initiale ("Marta R. Costa")
//     grâce au lookbehind négatif (?<! [A-ZÀ-Ý]\.) ;
//   - on ignore le "In " qui introduit le lieu ("...titre. In Proceedings...").
const AUTHOR_BLOCK =
  /(?<=[.)])(?<! [A-ZÀ-Ý]\.) (?=(?!In )[A-ZÀ-Ý][a-zà-ÿ’'-]+,? (?:[A-ZÀ-Ý]\.[ ]?[A-ZÀ-Ý]|[A-ZÀ-Ý][a-zà-ÿ]))/;

function extractAuthorDate(refsText: string): string[] {
  const flat = refsText.replace(/\n/g, " ").replace(/\s+/g, " ");

  // a) Style "Auteurs. Année. Titre." (année au milieu) — coupe au nouvel auteur.
  let parts = flat
    .split(AUTHOR_BLOCK)
    .map(clean)
    .filter((r) => r.length > 25 && /(?:18|19|20)\d{2}/.test(r));
  if (parts.length >= 3) return dedupe(parts);

  // b) Coupe après une année de fin de référence : "(2020)." ou "2020."
  parts = flat
    .split(/(?<=\(?(?:18|19|20)\d{2}[a-z]?\)?\.)\s+(?=[A-ZÀ-Ý])/)
    .map(clean)
    .filter((r) => r.length > 25 && /(?:18|19|20)\d{2}/.test(r));
  if (parts.length >= 3) return dedupe(parts);

  // c) Coupe sur un nouvel auteur "Nom, X." (initiales) en début de référence.
  parts = flat
    .split(/(?<=[.’'])\s+(?=[A-ZÀ-Ý][a-zà-ÿ]+,\s+[A-Z]\.)/)
    .map(clean)
    .filter((r) => r.length > 25 && /(?:18|19|20)\d{2}/.test(r));
  if (parts.length >= 3) return dedupe(parts);

  return [];
}

export function extractReferenceStrings(fullText: string): string[] {
  const refsText = locateReferenceSection(fullText);

  const numbered = extractNumbered(refsText);
  if (numbered && numbered.length >= 3) return dedupe(numbered);

  const authorDate = extractAuthorDate(refsText);
  if (authorDate.length >= 3) return authorDate;

  // Repli : lignes longues contenant une année.
  const byLine = refsText
    .split(/\n/)
    .map(clean)
    .filter((r) => r.length > 40 && /(?:18|19|20)\d{2}/.test(r));

  return dedupe(byLine);
}

function dedupe(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of arr) {
    const key = r.slice(0, 60).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(r);
    }
  }
  return out;
}
