export interface Reference {
  id: string;
  raw: string;          // texte brut de la référence tel qu'extrait
  matched: boolean;     // une correspondance bibliographique a-t-elle été trouvée ?
  title?: string;
  authors?: { firstName?: string; lastName?: string }[];
  year?: string;
  doi?: string;
  url?: string;
  abstract?: string;
  container?: string;   // revue / conférence / éditeur
  type?: string;        // type Crossref (journal-article, book-chapter, ...)
}
