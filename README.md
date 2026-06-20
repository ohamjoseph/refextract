# Fiche — Extracteur de références → Zotero

Téléversez un article (PDF), passez en revue ses **références** et leurs **résumés**, sélectionnez celles qui vous intéressent, puis envoyez-les dans **Zotero** — directement via l'API Web, ou en téléchargeant un fichier **RIS** à importer.

## Comment ça marche

1. **PDF → texte** : extraction du texte côté serveur avec `unpdf` (compatible serverless Vercel).
2. **Détection des références** : localisation de la section bibliographique puis découpage en références individuelles. Les **heuristiques** (sans clé, sans réseau) suffisent dans la grande majorité des cas :
   - recollage des mots coupés par césure et suppression des numéros de page ;
   - découpage des listes numérotées `[1]` / `(1)` / `1.` **validé par la suite croissante** `1, 2, 3…` — robuste même sur du texte aplati sans retours à la ligne, et insensible aux numéros de citation parasites ;
   - bibliographies **auteur-date** : coupe après l'année ou sur un nouvel auteur.
   - **LLM optionnel** (Groq, voir ci-dessous) en surcouche pour les bibliographies difficiles.
3. **Enrichissement** : chaque référence est appariée via l'API **Crossref** (recherche bibliographique floue → DOI + métadonnées), et le **résumé** est récupéré via **OpenAlex** (ou Crossref). Ces API sont gratuites et sans clé.
4. **Sélection** → **Zotero** : les items retenus sont convertis au format Zotero et, au choix :
   - envoyés via l'**API Web Zotero** (clé API + ID de bibliothèque) ;
   - exportés en **fichier RIS** (`lib/export.ts`) à importer dans Zotero (*Fichier → Importer*) — sans clé, hors-ligne, compatible aussi avec Mendeley/EndNote.

## Extraction par LLM (optionnelle)

L'application est conçue pour être **satisfaisante sans LLM**. Une clé accélère et fiabilise surtout les bibliographies auteur-date non numérotées :

- **Groq** (recommandé, clé gratuite sur <https://console.groq.com/keys>) : saisissez la clé directement dans l'interface (champ *« Clé Groq »*, stockée dans le navigateur), ou définissez `GROQ_API_KEY` côté serveur. Modèle utilisé : `llama-3.3-70b-versatile`.
- **Anthropic** : repli via la variable d'environnement `ANTHROPIC_API_KEY`.
- Priorité : clé Groq (UI ou `GROQ_API_KEY`) > `ANTHROPIC_API_KEY`. En cas d'absence ou d'échec, l'app bascule automatiquement sur les heuristiques.

## Déploiement sur Vercel (≈ 2 min)

1. Poussez ce dossier sur un dépôt GitHub.
2. Sur [vercel.com](https://vercel.com) → **Add New → Project** → importez le dépôt.
3. Framework détecté automatiquement (**Next.js**). Cliquez **Deploy**. C'est tout.
4. (Optionnel) Dans **Settings → Environment Variables**, ajoutez `ANTHROPIC_API_KEY` et/ou `CONTACT_EMAIL` (voir `.env.example`).

Ou en CLI :

```bash
npm i -g vercel
vercel
```

## Lancer en local

```bash
npm install
npm run dev      # http://localhost:3000
```

## Récupérer ses identifiants Zotero

- Clé API + userID : <https://www.zotero.org/settings/keys> → *Create new private key* avec l'autorisation **« Allow write access »**.
- Pour un **groupe**, utilisez le type *Groupe* et l'ID numérique visible dans l'URL du groupe.

Les identifiants ne sont stockés que dans votre navigateur (localStorage) et transmis uniquement au moment de l'envoi.

## Limites connues

- Les **PDF scannés** (images sans couche texte) ne sont pas pris en charge (il faudrait de l'OCR).
- Les **bibliographies auteur-date non numérotées** se découpent moins bien à partir d'un texte aplati → activez le mode LLM (`ANTHROPIC_API_KEY`) pour une fiabilité nettement supérieure.
- La liste est plafonnée à **120 références** par traitement pour rester dans le délai des fonctions serverless (60 s). Au-delà, envisagez un plan Vercel Pro ou un traitement par lots.

## Étendre vers d'autres gestionnaires

L'envoi est isolé dans `lib/zotero.ts` (`toZoteroItem` + `pushToZotero`). Pour ajouter Mendeley, un export BibTeX/RIS, etc., il suffit d'ajouter un module équivalent et une route `app/api/<cible>/route.ts`.
