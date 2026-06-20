"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { Reference } from "@/lib/types";
import { referencesToRIS } from "@/lib/export";

type ZoteroCreds = {
  apiKey: string;
  libraryType: "user" | "group";
  libraryId: string;
};

const CREDS_KEY = "zotero-creds-v1";
const GROQ_KEY = "groq-key-v1";

function loadGroqKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(GROQ_KEY) || "";
  } catch {
    return "";
  }
}

function loadCreds(): ZoteroCreds {
  if (typeof window === "undefined") return { apiKey: "", libraryType: "user", libraryId: "" };
  try {
    return { ...{ apiKey: "", libraryType: "user", libraryId: "" }, ...JSON.parse(localStorage.getItem(CREDS_KEY) || "{}") };
  } catch {
    return { apiKey: "", libraryType: "user", libraryId: "" };
  }
}

function authorsLine(ref: Reference): string {
  const a = ref.authors || [];
  if (a.length === 0) return "Auteurs inconnus";
  const names = a.slice(0, 3).map((x) => x.lastName || x.firstName || "").filter(Boolean);
  return names.join(", ") + (a.length > 3 ? " et al." : "");
}

export default function Page() {
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refs, setRefs] = useState<Reference[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const [creds, setCreds] = useState<ZoteroCreds>(loadCreds);
  const [groqKey, setGroqKey] = useState<string>(loadGroqKey);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  const saveCreds = (next: Partial<ZoteroCreds>) => {
    const merged = { ...creds, ...next };
    setCreds(merged);
    try { localStorage.setItem(CREDS_KEY, JSON.stringify(merged)); } catch {}
  };

  const saveGroqKey = (value: string) => {
    setGroqKey(value);
    try { localStorage.setItem(GROQ_KEY, value); } catch {}
  };

  const onFile = (f: File | null) => {
    if (f && f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) {
      setError("Veuillez choisir un fichier PDF.");
      return;
    }
    setFile(f);
    setError(null);
  };

  const extract = useCallback(async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setRefs([]);
    setSelected(new Set());
    setExpanded(new Set());
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (groqKey.trim()) fd.append("groqKey", groqKey.trim());
      const res = await fetch("/api/extract", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Échec de l'extraction.");
      setRefs(data.references);
      setTruncated(!!data.truncated);
      // Présélectionne les références appariées.
      setSelected(new Set(data.references.filter((r: Reference) => r.matched).map((r: Reference) => r.id)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [file, groqKey]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };
  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };
  const selectAll = () => setSelected(new Set(refs.map((r) => r.id)));
  const selectNone = () => setSelected(new Set());

  const selectedRefs = useMemo(() => refs.filter((r) => selected.has(r.id)), [refs, selected]);

  const send = useCallback(async () => {
    if (selectedRefs.length === 0) return;
    setSending(true);
    setResult(null);
    setError(null);
    try {
      const res = await fetch("/api/zotero", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          references: selectedRefs,
          apiKey: creds.apiKey,
          libraryType: creds.libraryType,
          libraryId: creds.libraryId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Échec de l'envoi.");
      setResult(`${data.successCount} référence(s) ajoutée(s) à Zotero${data.failedCount ? `, ${data.failedCount} en échec` : ""}.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }, [selectedRefs, creds]);

  const downloadRIS = useCallback(() => {
    if (selectedRefs.length === 0) return;
    const ris = referencesToRIS(selectedRefs);
    const blob = new Blob([ris], { type: "application/x-research-info-systems" });
    const url = URL.createObjectURL(blob);
    const base = file?.name.replace(/\.pdf$/i, "") || "references";
    const a = document.createElement("a");
    a.href = url;
    a.download = `${base}.ris`;
    a.click();
    URL.revokeObjectURL(url);
  }, [selectedRefs, file]);

  const canSend = selectedRefs.length > 0 && creds.apiKey && creds.libraryId && !sending;

  return (
    <>
      <header className="masthead">
        <h1>Fiche</h1>
        <span className="tag">article → références → zotero</span>
      </header>

      <div className="shell">
        {/* ---------- Sidebar ---------- */}
        <aside className="sidebar">
          <div className="block">
            <h2>Article</h2>
            <div
              className={"dropzone" + (dragging ? " drag" : "")}
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); onFile(e.dataTransfer.files?.[0] || null); }}
            >
              {file ? (
                <div className="file">{file.name}</div>
              ) : (
                <>
                  <div>Déposez un PDF ici</div>
                  <div className="hint">ou cliquez pour parcourir</div>
                </>
              )}
              <input
                ref={inputRef}
                type="file"
                accept="application/pdf"
                hidden
                onChange={(e) => onFile(e.target.files?.[0] || null)}
              />
            </div>
            <button className="btn-primary" style={{ marginTop: 12 }} disabled={!file || loading} onClick={extract}>
              {loading ? (<><span className="spinner" />Extraction…</>) : "Extraire les références"}
            </button>

            <label className="field" style={{ marginTop: 12 }}>
              <span>Clé Groq (optionnelle)</span>
              <input
                type="password"
                value={groqKey}
                placeholder="gsk_…"
                onChange={(e) => saveGroqKey(e.target.value)}
              />
            </label>
            <p className="helplink">
              Améliore le découpage des bibliographies difficiles. Sans clé, l'extraction
              fonctionne par heuristiques. Clé gratuite sur{" "}
              <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console.groq.com/keys</a>.
            </p>
          </div>

          <div className="block">
            <h2>Destination Zotero</h2>
            <label className="field">
              <span>Clé API Zotero</span>
              <input
                type="password"
                value={creds.apiKey}
                placeholder="••••••••••••••••"
                onChange={(e) => saveCreds({ apiKey: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Type de bibliothèque</span>
              <select value={creds.libraryType} onChange={(e) => saveCreds({ libraryType: e.target.value as any })}>
                <option value="user">Personnelle (user)</option>
                <option value="group">Groupe (group)</option>
              </select>
            </label>
            <label className="field">
              <span>{creds.libraryType === "group" ? "ID du groupe" : "ID utilisateur (userID)"}</span>
              <input
                type="text"
                value={creds.libraryId}
                placeholder="ex. 1234567"
                onChange={(e) => saveCreds({ libraryId: e.target.value })}
              />
            </label>
            <p className="helplink">
              Clé et ID sur <a href="https://www.zotero.org/settings/keys" target="_blank" rel="noreferrer">zotero.org/settings/keys</a> (autorisation d'écriture requise).
            </p>
          </div>
        </aside>

        {/* ---------- Main ---------- */}
        <main className="main">
          {error && <div className="notice">{error}</div>}
          {result && <div className="notice ok">{result}</div>}

          {refs.length === 0 && !loading && !error && (
            <div className="placeholder">
              <div className="big">Aucune référence pour l'instant</div>
              <div>Téléversez un article et lancez l'extraction pour voir apparaître ses références ici.</div>
            </div>
          )}

          {refs.length > 0 && (
            <>
              <div className="toolbar">
                <span className="count"><b>{selected.size}</b> / {refs.length} sélectionnée(s)</span>
                <button className="btn-ghost" onClick={selectAll}>Tout sélectionner</button>
                <button className="btn-ghost" onClick={selectNone}>Tout désélectionner</button>
                <span className="spacer" />
                <button
                  className="btn-ghost"
                  disabled={selectedRefs.length === 0}
                  onClick={downloadRIS}
                  title="Télécharge un fichier .ris à importer dans Zotero (Fichier → Importer)"
                >
                  Télécharger (.ris)
                </button>
                <button className="btn-send" disabled={!canSend} onClick={send}>
                  {sending ? (<><span className="spinner" />Envoi…</>) : `Envoyer vers Zotero (${selectedRefs.length})`}
                </button>
              </div>

              {truncated && (
                <div className="notice">Liste tronquée à 120 références pour respecter le délai de traitement.</div>
              )}

              <div className="cards">
                {refs.map((ref, i) => {
                  const isSel = selected.has(ref.id);
                  const isOpen = expanded.has(ref.id);
                  return (
                    <article
                      key={ref.id}
                      className={"card" + (isSel ? " selected" : "") + (!ref.matched ? " unmatched" : "")}
                    >
                      <div className="spine" />
                      <div className="num">{String(i + 1).padStart(2, "0")}</div>
                      <div className="body">
                        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                          <input
                            className="check"
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggle(ref.id)}
                            aria-label={`Sélectionner la référence ${i + 1}`}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <h3 className="title" onClick={() => toggleExpand(ref.id)}>
                              {ref.title || ref.raw.slice(0, 120)}
                              {!ref.matched && <span className="badge unmatched">non appariée</span>}
                            </h3>
                            <div className="meta">
                              {ref.matched ? (
                                <>
                                  {authorsLine(ref)}{ref.year ? ` · ${ref.year}` : ""}
                                  {ref.container ? ` · ${ref.container}` : ""}
                                  {ref.doi && (
                                    <> · <a className="doi" href={`https://doi.org/${ref.doi}`} target="_blank" rel="noreferrer">{ref.doi}</a></>
                                  )}
                                </>
                              ) : (
                                <span className="raw">{ref.raw}</span>
                              )}
                            </div>

                            {ref.abstract && (
                              <>
                                {isOpen && <p className="abstract">{ref.abstract}</p>}
                                <button className="toggle" onClick={() => toggleExpand(ref.id)}>
                                  {isOpen ? "Masquer le résumé" : "Afficher le résumé"}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </main>
      </div>
    </>
  );
}
