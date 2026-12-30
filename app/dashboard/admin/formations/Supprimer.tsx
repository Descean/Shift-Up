"use client";
import { useState } from "react";
import toast from "react-hot-toast";

/** Suppression définitive en deux temps : le premier appui demande confirmation dans la page. */
export default function Supprimer({ url, quoi, onFait }: { url: string; quoi: string; onFait: () => void }) {
  const [etape, setEtape] = useState<"repos" | "confirmer" | "envoi">("repos");
  async function supprimer() {
    setEtape("envoi");
    const r = await fetch(url, { method: "DELETE" }).catch(() => null);
    if (r?.ok) { toast.success("Supprimé."); onFait(); }
    else toast.error((await r?.json().catch(() => null))?.error ?? "Suppression impossible.");
    setEtape("repos");
  }
  const b = "text-xs font-semibold rounded-lg px-3 py-2 disabled:opacity-50";
  if (etape === "repos") return <button type="button" onClick={() => setEtape("confirmer")} className={`${b} bg-red-50 text-red-700 border border-red-200`}>Supprimer</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-primary">
      Supprimer définitivement {quoi} ?
      <button type="button" disabled={etape === "envoi"} onClick={supprimer} className={`${b} bg-red-700 text-white`}>Oui, supprimer</button>
      <button type="button" disabled={etape === "envoi"} onClick={() => setEtape("repos")} className={`${b} border border-gray-200`}>Non</button>
    </span>
  );
}
