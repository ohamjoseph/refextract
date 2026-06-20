import { NextRequest, NextResponse } from "next/server";
import { pushToZotero } from "@/lib/zotero";
import type { Reference } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const references: Reference[] = body.references || [];
    const apiKey: string = (body.apiKey || "").trim();
    const libraryType: "user" | "group" = body.libraryType === "group" ? "group" : "user";
    const libraryId: string = (body.libraryId || "").trim();

    if (!apiKey) return NextResponse.json({ error: "Clé API Zotero manquante." }, { status: 400 });
    if (!libraryId)
      return NextResponse.json({ error: "Identifiant de bibliothèque Zotero manquant." }, { status: 400 });
    if (references.length === 0)
      return NextResponse.json({ error: "Aucune référence sélectionnée." }, { status: 400 });

    const result = await pushToZotero(references, apiKey, { type: libraryType, id: libraryId });

    if (!result.ok && result.successCount === 0) {
      return NextResponse.json(
        { error: result.message || "Échec de l'envoi vers Zotero.", ...result },
        { status: result.status >= 400 ? result.status : 502 }
      );
    }

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      { error: "Erreur lors de l'envoi : " + (err?.message || "erreur inconnue") },
      { status: 500 }
    );
  }
}
