import { locateReferenceSection } from "./references";

/**
 * Extraction OPTIONNELLE des références par LLM. L'application reste pleinement
 * fonctionnelle sans (voir lib/references.ts) ; le LLM n'apporte un gain que sur
 * les bibliographies auteur-date difficiles.
 *
 * Fournisseurs supportés, par ordre de priorité :
 *   1. Groq   — clé fournie par l'utilisateur (champ UI) ou GROQ_API_KEY.
 *   2. Anthropic — ANTHROPIC_API_KEY (variable d'environnement).
 *
 * Renvoie un tableau de chaînes de références, ou null si indisponible / échec
 * (l'appelant bascule alors sur les heuristiques).
 */

export interface LLMOptions {
  groqKey?: string;
}

const PROMPT = (section: string) =>
  `Voici la section bibliographique d'un article scientifique, extraite d'un PDF (la mise en forme est perdue). Sépare-la en références individuelles.

Réponds UNIQUEMENT avec un objet JSON de la forme {"references": ["...", "..."]}, sans aucun texte autour ni balises Markdown. Recolle les références coupées par des retours à la ligne. Ignore les en-têtes, numéros de page et notes de bas de page.

TEXTE :
"""
${section}
"""`;

/** Extrait le tableau de références d'une réponse LLM (objet ou tableau JSON). */
function parseReferences(text: string): string[] | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    const arr = Array.isArray(parsed) ? parsed : parsed?.references;
    if (Array.isArray(arr)) {
      return arr.filter((s) => typeof s === "string" && s.length > 20);
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function callGroq(apiKey: string, section: string): Promise<string[] | null> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      temperature: 0,
      max_tokens: 8000,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: PROMPT(section) }],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return parseReferences(data?.choices?.[0]?.message?.content || "");
}

async function callAnthropic(apiKey: string, section: string): Promise<string[] | null> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 8000,
      messages: [{ role: "user", content: PROMPT(section) }],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const text = (data.content || []).map((b: any) => (b.type === "text" ? b.text : "")).join("");
  return parseReferences(text);
}

export async function extractReferencesWithLLM(
  fullText: string,
  opts: LLMOptions = {}
): Promise<string[] | null> {
  const groqKey = opts.groqKey?.trim() || process.env.GROQ_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!groqKey && !anthropicKey) return null;

  const section = locateReferenceSection(fullText).slice(0, 60000);

  try {
    if (groqKey) return await callGroq(groqKey, section);
    return await callAnthropic(anthropicKey!, section);
  } catch {
    return null;
  }
}
