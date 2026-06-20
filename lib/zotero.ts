import type { Reference } from "./types";

/** Correspondance type Crossref -> itemType Zotero. */
function zoteroItemType(crossrefType?: string): string {
  switch (crossrefType) {
    case "book":
    case "monograph":
      return "book";
    case "book-chapter":
    case "book-section":
      return "bookSection";
    case "proceedings-article":
      return "conferencePaper";
    case "report":
      return "report";
    case "dissertation":
      return "thesis";
    case "posted-content":
      return "preprint";
    default:
      return "journalArticle";
  }
}

/** Transforme une référence enrichie en item conforme à l'API Zotero. */
export function toZoteroItem(ref: Reference): Record<string, any> {
  const itemType = zoteroItemType(ref.type);
  const creators = (ref.authors || [])
    .filter((a) => a.lastName || a.firstName)
    .map((a) => ({
      creatorType: "author",
      firstName: a.firstName || "",
      lastName: a.lastName || "",
    }));

  const item: Record<string, any> = {
    itemType,
    title: ref.title || ref.raw.slice(0, 200),
    creators,
    date: ref.year || "",
    abstractNote: ref.abstract || "",
    DOI: ref.doi || "",
    url: ref.url || (ref.doi ? `https://doi.org/${ref.doi}` : ""),
  };

  // Le champ "revue/conférence" dépend du type d'item.
  if (ref.container) {
    if (itemType === "journalArticle") item.publicationTitle = ref.container;
    else if (itemType === "conferencePaper") item.proceedingsTitle = ref.container;
    else if (itemType === "bookSection") item.bookTitle = ref.container;
  }

  // Si aucune correspondance trouvée, on conserve la chaîne brute en note.
  if (!ref.matched) {
    item.title = ref.title || ref.raw.slice(0, 200);
    item.extra = `Référence non appariée :\n${ref.raw}`;
  }

  return item;
}

export interface ZoteroResult {
  ok: boolean;
  successCount: number;
  failedCount: number;
  status: number;
  message?: string;
}

/**
 * Envoie les références sélectionnées vers une bibliothèque Zotero.
 * `target` = { type: "user" | "group", id: "<libraryID>" }.
 */
export async function pushToZotero(
  refs: Reference[],
  apiKey: string,
  target: { type: "user" | "group"; id: string }
): Promise<ZoteroResult> {
  const items = refs.map(toZoteroItem);
  const base = target.type === "group" ? "groups" : "users";
  const endpoint = `https://api.zotero.org/${base}/${target.id}/items`;

  // L'API Zotero accepte jusqu'à 50 items par requête.
  let successCount = 0;
  let failedCount = 0;
  let lastStatus = 200;

  for (let i = 0; i < items.length; i += 50) {
    const batch = items.slice(i, i + 50);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Zotero-API-Key": apiKey,
        "Zotero-API-Version": "3",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(batch),
    });
    lastStatus = res.status;

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        successCount,
        failedCount: failedCount + batch.length,
        status: res.status,
        message: text || `Zotero a renvoyé le statut ${res.status}`,
      };
    }

    const json = await res.json().catch(() => ({}));
    successCount += Object.keys(json.success || {}).length;
    failedCount += Object.keys(json.failed || {}).length;
  }

  return { ok: failedCount === 0, successCount, failedCount, status: lastStatus };
}
