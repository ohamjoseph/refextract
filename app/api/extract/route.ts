import { NextRequest, NextResponse } from "next/server";
import { pdfToText } from "@/lib/pdf";
import { extractReferenceStrings } from "@/lib/references";
import { extractReferencesWithLLM } from "@/lib/llm";
import { enrichAll } from "@/lib/enrich";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Aucun fichier PDF reçu." }, { status: 400 });
    }
    if (file.size > 25 * 1024 * 1024) {
      return NextResponse.json({ error: "Fichier trop volumineux (max 25 Mo)." }, { status: 413 });
    }

    const groqKey = (form.get("groqKey") as string) || "";

    const buffer = await file.arrayBuffer();
    const text = await pdfToText(buffer);

    // Heuristiques par défaut ; LLM (Groq) en surcouche si une clé est fournie.
    let rawRefs =
      (await extractReferencesWithLLM(text, { groqKey })) ?? extractReferenceStrings(text);

    if (rawRefs.length === 0) {
      return NextResponse.json(
        { error: "Aucune référence détectée. Le PDF est peut-être scanné (image) ou sans section bibliographique." },
        { status: 422 }
      );
    }

    // Garde-fou pour respecter le délai serverless.
    const capped = rawRefs.slice(0, 120);
    const references = await enrichAll(capped);

    return NextResponse.json({
      count: references.length,
      truncated: rawRefs.length > capped.length,
      references,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: "Échec du traitement du PDF : " + (err?.message || "erreur inconnue") },
      { status: 500 }
    );
  }
}
