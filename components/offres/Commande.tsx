"use client";

/** Le client joint le plan topographique (ou ses documents), dit ce qu'il veut, puis passe au paiement. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { televerser } from "@/lib/televerser";
import { fcfa } from "@/components/espace/elements";

export default function Commande({ id, titre, prix, auteur, delai, compris, plan, fiche }: { id: string; titre: string; prix: number; auteur: string; delai: string | null; compris: string; plan: boolean; fiche: string }) {
  const router = useRouter();
  const [fichiers, setFichiers] = useState<{ url: string; nom: string }[]>([]);
  const [consigne, setConsigne] = useState("");
  const [telephone, setTelephone] = useState("");
  const [occupe, setOccupe] = useState<"" | "fichier" | "envoi">("");
  const champ = "w-full rounded-xl border border-su-lavande px-4 py-3 text-sm focus:border-su-bleu focus:outline-none";

  async function ajouter(l: FileList | null) {
    if (!l?.length) return;
    setOccupe("fichier");
    for (const f of Array.from(l).slice(0, 8 - fichiers.length)) {
      try { const r = await televerser(f); setFichiers((x) => [...x, { url: r.url, nom: f.name }]); }
      catch (e) { toast.error(`${f.name} : ${(e as Error).message}`); }
    }
    setOccupe("");
  }
  async function commander(e: React.FormEvent) {
    e.preventDefault(); setOccupe("envoi");
    try {
      const r = await fetch("/api/offres/commander", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offreId: id, consigne, telephone, fichiers }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error ?? "Commande impossible."); setOccupe(""); return; }
      router.push(`/dashboard/client/prestations?id=${d.id}`);
    } catch { toast.error("Connexion interrompue. Réessayez."); setOccupe(""); }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-bold text-su-nuit">{plan ? "Adapter ce plan à votre terrain" : "Votre commande"}</h1>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form onSubmit={commander} className="space-y-5 rounded-2xl border border-su-lavande bg-white p-5 sm:p-6">
          <div>
            <p className="text-sm font-bold text-su-nuit">{plan ? "Plan topographique de la parcelle" : "Vos documents (facultatif)"}</p>
            {plan && <p className="mt-0.5 text-xs text-gray-600">Le levé fait par un géomètre : PDF, photo ou fichier. Ajoutez d&apos;autres documents si besoin.</p>}
            <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-su-lavande px-4 py-6 text-sm font-semibold text-su-bleu focus-within:border-su-bleu hover:border-su-bleu">
              <i className="fas fa-paperclip" />{occupe === "fichier" ? "Envoi du fichier…" : "Choisir des fichiers"}
              <input type="file" multiple className="sr-only" disabled={Boolean(occupe) || fichiers.length >= 8} onChange={(e) => { void ajouter(e.target.files); e.target.value = ""; }} />
            </label>
            <ul className="mt-2 space-y-1 text-sm text-gray-700">{fichiers.map((f) => <li key={f.url} className="flex justify-between gap-3"><span className="truncate"><i className="fas fa-check mr-2 text-su-bleu" />{f.nom}</span><button type="button" className="text-xs text-gray-600 underline" onClick={() => setFichiers(fichiers.filter((x) => x.url !== f.url))}>Retirer</button></li>)}</ul>
          </div>
          <label className="block text-sm font-bold text-su-nuit">{plan ? "Les changements que vous voulez" : "Votre besoin"}
            <textarea rows={5} required={!plan} value={consigne} onChange={(e) => setConsigne(e.target.value)} placeholder={plan ? "Ex. une chambre de plus, la cuisine côté cour, le portail à droite" : "Expliquez ce que vous attendez"} className={`${champ} mt-2 font-normal`} />
          </label>
          <label className="block text-sm font-bold text-su-nuit">Votre téléphone (WhatsApp)
            <input required type="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} placeholder="01 XX XX XX XX" className={`${champ} mt-2 font-normal`} />
          </label>
          <button type="submit" disabled={Boolean(occupe) || (plan && !fichiers.length)} className="w-full rounded-xl bg-su-nuit py-4 font-bold text-white hover:bg-su-cadet disabled:opacity-50">{occupe === "envoi" ? "Enregistrement…" : `Continuer vers le paiement (${fcfa(prix)})`}</button>
          <p className="text-xs text-gray-600">Si vos changements dépassent ce que le prix comprend, vous pourrez demander un nouveau prix avant de payer.</p>
        </form>
        <aside className="rounded-2xl border border-su-lavande bg-white p-5">
          <p className="font-bold text-su-nuit">{titre}</p>
          {fiche && <p className="mt-1 text-sm text-gray-600">{fiche}</p>}
          <p className="mt-3 text-2xl font-extrabold text-su-nuit">{fcfa(prix)}</p>
          <p className="text-xs text-gray-600">Par {auteur}{delai ? `, livré en ${delai}` : ""}</p>
          <p className="mt-4 text-sm font-semibold text-su-nuit">Le prix comprend</p>
          <p className="mt-1 whitespace-pre-line text-sm text-gray-700">{compris}</p>
        </aside>
      </div>
    </div>
  );
}
