"use client";

/** Direction : règles de l'affiliation et commissions par personne. */
import Link from "next/link";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { partager, type ReglesAffiliation } from "@/lib/affiliation-regles";

type Affilie = { id: string; nom: string; email: string; clients: number; attente: number; acquis: number; verse: number };
const F = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} F`;
const carte = "rounded-2xl border border-su-lavande bg-white p-5";
const champ = "rounded-xl border border-gray-200 px-3 py-2 text-sm";

export default function AdminAffiliation() {
  const [r, setR] = useState<ReglesAffiliation | null>(null);
  const [liste, setListe] = useState<Affilie[]>([]);
  const [refus, setRefus] = useState("");
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    fetch("/api/admin/affiliation").then(async (x) => { const d = await x.json(); if (!x.ok) throw new Error(d.error); setR(d.regles); setListe(d.affilies); }).catch((e) => setRefus(e.message || "Chargement impossible."));
  }, []);
  async function enregistrer() {
    setEnvoi(true);
    try {
      const x = await fetch("/api/admin/affiliation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r) });
      const d = await x.json().catch(() => ({}));
      if (!x.ok) { toast.error(d.error ?? "Non enregistré."); return; }
      setR(d.regles); toast.success("Règles enregistrées.");
    } catch { toast.error("Connexion interrompue."); } finally { setEnvoi(false); }
  }
  if (refus) return <p className="p-8 text-sm text-gray-700">{refus}</p>;
  if (!r) return <p className="p-8 text-sm text-gray-600">Chargement…</p>;
  const tranche = (i: number, x: Partial<ReglesAffiliation["tranches"][number]>) => setR({ ...r, tranches: r.tranches.map((t, j) => (j === i ? { ...t, ...x } : t)) });

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div><h1 className="font-syne text-2xl font-black text-primary">Affiliation</h1><p className="text-sm text-gray-600">La commission se calcule sur les frais de montage payés. Un changement ne touche pas les commissions déjà acquises.</p></div>
      <div className={carte}>
        <label className="flex items-center gap-2 text-sm font-semibold text-primary"><input type="checkbox" checked={r.actif} onChange={(e) => setR({ ...r, actif: e.target.checked })} /> Affiliation ouverte</label>
        <div className="mt-4 space-y-2">
          {r.tranches.map((t, i) => {
            const ex = t.des || 50_000, p = partager(r, ex, ex);
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
                À partir de <input type="number" min={0} step={10000} aria-label="Frais de montage à partir de" disabled={i === 0} className={`${champ} w-32 disabled:bg-gray-50`} value={t.des} onChange={(e) => tranche(i, { des: Number(e.target.value) })} /> F :
                <input type="number" min={0} max={50} aria-label="Commission en pour cent" className={`${champ} w-20`} value={Math.round(t.taux * 100)} onChange={(e) => tranche(i, { taux: Number(e.target.value) / 100 })} /> %
                <span className="text-xs text-gray-600">Pour {F(ex)} : {F(p.direct)} à celui qui amène le client, {F(p.parrain)} à celui qui l&apos;a invité</span>
                {i > 0 && <button type="button" className="text-xs text-gray-600 underline" onClick={() => setR({ ...r, tranches: r.tranches.filter((_, j) => j !== i) })}>Retirer</button>}
              </div>
            );
          })}
          {r.tranches.length < 6 && <button type="button" className="text-sm font-semibold text-accent" onClick={() => setR({ ...r, tranches: [...r.tranches, { des: (r.tranches.at(-1)?.des ?? 0) + 500_000, taux: r.tranches.at(-1)?.taux ?? 0.1 }] })}>Ajouter un palier</button>}
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-sm text-gray-700">
          <label>Part du second niveau <input type="number" min={0} max={50} className={`${champ} w-20`} value={Math.round(r.partParrain * 100)} onChange={(e) => setR({ ...r, partParrain: Number(e.target.value) / 100 })} /> % de la commission</label>
          <label>Versement minimum <input type="number" min={500} className={`${champ} w-28`} value={r.minimum} onChange={(e) => setR({ ...r, minimum: Number(e.target.value) })} /> F</label>
        </div>
        <button type="button" disabled={envoi} onClick={enregistrer} className="mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Enregistrer</button>
      </div>
      <div className={carte}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-syne text-lg font-bold text-primary">Personnes affiliées ({liste.length})</h2><Link href="/dashboard/admin/finances/versements" className="text-sm font-semibold text-accent underline">Demandes de versement</Link></div>
        {!liste.length ? <p className="mt-3 text-sm text-gray-600">Personne n&apos;a encore demandé son lien.</p> : (
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm text-gray-700">
            <thead><tr className="border-b border-gray-100 text-primary">{["Personne", "Clients", "Dossiers en cours", "Acquis", "Versé"].map((h) => <th key={h} className="py-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{liste.map((a) => <tr key={a.id} className="border-b border-gray-50"><td className="py-2 pr-3">{a.nom}<span className="block text-xs text-gray-600">{a.email}</span></td><td className="pr-3">{a.clients}</td><td className="pr-3">{F(a.attente)}</td><td className="pr-3 font-semibold">{F(a.acquis)}</td><td>{F(a.verse)}</td></tr>)}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
