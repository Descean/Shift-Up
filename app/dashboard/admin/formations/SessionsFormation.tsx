"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import type { SessionFormation } from "@/lib/formations";
import Supprimer from "./Supprimer";

export interface FormationAdmin {
  slug: string; titre: string; description: string | null; lieu: string;
  prixFCFA: number; placesMax: number; isActive: boolean; dateDebut: string; dateFin: string; dossiers: number;
  inscrits: number; doivent: number; resteTotal: number; session: SessionFormation | null;
}
type Seance = { jour: string; debut: string; fin: string; titre: string };
type Brouillon = {
  slug: string; titre: string; description: string; lieu: string; prix: string; places: string;
  isActive: boolean; lienVisio: string; groupe: boolean; clotureJour: string; clotureHeure: string; seances: Seance[]; existe: boolean;
};

// Le Bénin est à GMT+1 toute l'année : les heures saisies sont des heures du Bénin
const versIso = (jour: string, heure: string) => new Date(`${jour}T${heure}:00+01:00`).toISOString();
const local = (iso: string) => new Date(new Date(iso).getTime() + 3_600_000).toISOString();

/** Session de fin d'année, proposée tant qu'elle n'a pas été enregistrée. */
const MODELE_2027: Brouillon = {
  existe: false, slug: "montage-dossiers-2027", titre: "Montage de dossiers d'appels d'offres",
  description: "Nouvelle année, nouveau métier : montez des dossiers d'appels d'offres et gagnez votre vie en 2027.",
  lieu: "En ligne, par visioconférence", prix: "10500", places: "100", isActive: true, lienVisio: "", groupe: false,
  clotureJour: "2026-12-28", clotureHeure: "23:59",
  seances: [
    { jour: "2026-12-29", debut: "19:00", fin: "21:00", titre: "Lire le dossier d'appel d'offres et réunir les pièces" },
    { jour: "2026-12-30", debut: "19:00", fin: "21:00", titre: "Monter l'offre technique et construire l'offre financière" },
    { jour: "2027-01-09", debut: "19:00", fin: "21:00", titre: "Contrôler, déposer, et vendre ce service via shiftup.bj" },
  ],
};
const VIDE: Brouillon = { ...MODELE_2027, slug: "", titre: "", description: "", prix: "", places: "50", clotureJour: "", clotureHeure: "23:59", seances: [{ jour: "", debut: "19:00", fin: "21:00", titre: "" }] };

function depuis(f: FormationAdmin): Brouillon {
  const c = f.session?.cloture ? local(f.session.cloture) : "";
  return {
    existe: true, slug: f.slug, titre: f.titre, description: f.description ?? "", lieu: f.lieu, prix: String(f.prixFCFA), places: String(f.placesMax),
    isActive: f.isActive, lienVisio: f.session?.lienVisio ?? "", groupe: f.session?.vue === "groupe", clotureJour: c.slice(0, 10), clotureHeure: c.slice(11, 16) || "23:59",
    seances: (f.session?.seances ?? []).map((s) => ({ jour: local(s.debut).slice(0, 10), debut: local(s.debut).slice(11, 16), fin: local(s.fin).slice(11, 16), titre: s.titre })),
  };
}

const champ = "w-full text-sm border border-gray-200 rounded-xl px-3.5 py-2 outline-none focus:border-accent bg-white";
const bouton = "text-sm font-semibold rounded-xl px-4 min-h-[40px] disabled:opacity-50";

export default function SessionsFormation({ formations, salle, onChange }: { formations: FormationAdmin[]; salle: boolean; onChange: () => void }) {
  const [b, setB] = useState<Brouillon | null>(null);
  const [occupe, setOccupe] = useState(false);
  const maj = (x: Partial<Brouillon>) => setB((p) => (p ? { ...p, ...x } : p));
  const majSeance = (i: number, x: Partial<Seance>) => setB((p) => (p ? { ...p, seances: p.seances.map((s, j) => (j === i ? { ...s, ...x } : s)) } : p));
  // Seules les sessions gérées ici (séances enregistrées) sont modifiables
  const sessions = formations.filter((f) => f.session);
  const terminees = formations.filter((f) => new Date(f.dateFin) < new Date());
  const modeleAbsent = formations.length > 0 && !formations.some((f) => f.slug === MODELE_2027.slug);

  async function envoyer(corps: unknown) {
    setOccupe(true);
    try {
      const r = await fetch("/api/admin/formations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? d.erreur ?? "Erreur");
      return d;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    } finally {
      setOccupe(false);
    }
  }

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    if (!b) return;
    const ok = await envoyer({
      action: "enregistrer", slug: b.slug, titre: b.titre, description: b.description, lieu: b.lieu,
      prixFCFA: Number(b.prix), placesMax: Number(b.places), isActive: b.isActive,
      session: {
        enLigne: true, lienVisio: b.lienVisio.trim(), vue: b.groupe ? "groupe" : "formateur",
        cloture: b.clotureJour ? versIso(b.clotureJour, b.clotureHeure || "23:59") : null,
        seances: b.seances.map((s) => ({ debut: versIso(s.jour, s.debut), fin: versIso(s.jour, s.fin), titre: s.titre })),
      },
    });
    if (ok) { toast.success("Session enregistrée."); setB(null); onChange(); }
  }

  async function envoyerLien(f: FormationAdmin) {
    if (!window.confirm(`Envoyer un e-mail et un message WhatsApp aux ${f.inscrits} inscrit(s) de « ${f.titre} » ?`)) return;
    const d = await envoyer({ action: "envoyer_lien", slug: f.slug });
    if (d) toast.success(`${d.inscrits} inscrit(s) : ${d.courriels} e-mail(s) et ${d.whatsapp} message(s) WhatsApp envoyés.`);
  }

  return (
    <section className="bg-white rounded-2xl border border-su-lavande p-4 sm:p-5 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 className="font-syne font-bold text-lg text-primary">Sessions en ligne</h2>
        <div className="flex flex-wrap gap-2">
          {modeleAbsent && <button type="button" onClick={() => setB(MODELE_2027)} className={`${bouton} bg-primary text-white`}>Ouvrir la session 2027</button>}
          <button type="button" onClick={() => setB(VIDE)} className={`${bouton} border border-gray-200 text-primary`}>Nouvelle session</button>
        </div>
      </div>

      {sessions.length === 0 && !b && <p className="text-sm text-gray-500">Aucune session en ligne enregistrée.</p>}
      {sessions.map((f) => (
        <div key={f.slug} className="flex flex-wrap items-center gap-3 border-t border-gray-100 py-3">
          <div className="flex-1 min-w-[220px]">
            <p className="font-semibold text-primary text-sm">{f.titre}{!f.isActive && " (masquée)"}</p>
            <p className="text-xs text-gray-500">{f.inscrits} inscrit(s) sur {f.placesMax} · {f.prixFCFA.toLocaleString("fr-FR")} FCFA · /formations/{f.slug}</p>
            {f.inscrits > 0 && <p className="text-xs text-gray-700">Tout payé : {f.inscrits - f.doivent}{f.doivent > 0 && ` · Solde à recevoir : ${f.doivent} (${f.resteTotal.toLocaleString("fr-FR")} FCFA)`}</p>}
            <p className="text-xs text-gray-500">{f.session?.lienVisio ? "Vidéo : lien extérieur enregistré" : salle ? "Vidéo : salle du site" : "Vidéo : salle du site à brancher (clé Daily)"}</p>
          </div>
          <button type="button" onClick={() => setB(depuis(f))} className={`${bouton} border border-gray-200 text-primary`}>Modifier</button>
          <button type="button" disabled={occupe || !f.inscrits} onClick={() => envoyerLien(f)} className={`${bouton} border border-gray-200 text-primary`}>Envoyer à chacun son lien</button>
          <a href={`/dashboard/admin/formations/salle/${f.slug}`} className={`${bouton} bg-primary text-white inline-flex items-center`}>Ouvrir la salle</a>
        </div>
      ))}

      {terminees.length > 0 && (
        <div className="border-t border-gray-100 pt-4 mt-1">
          <h3 className="font-semibold text-primary text-sm mb-1">Formations terminées</h3>
          {terminees.map((f) => (
            <div key={f.slug} className="flex flex-wrap items-center gap-3 py-2">
              <p className="flex-1 min-w-[220px] text-sm text-primary">{f.titre}<span className="block text-xs text-gray-600">{new Date(f.dateDebut).toLocaleDateString("fr-FR")} · {f.dossiers} inscription(s) · /formations/{f.slug}</span></p>
              {f.dossiers ? <span className="text-xs text-gray-600">Supprimez d&apos;abord ses inscriptions</span> : <Supprimer url={`/api/admin/formations?slug=${f.slug}`} quoi="cette formation" onFait={onChange} />}
            </div>
          ))}
        </div>
      )}

      {b && (
        <form onSubmit={enregistrer} className="border-t border-gray-100 pt-4 mt-2 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <Libelle t="Titre"><input required className={champ} value={b.titre} onChange={(e) => maj({ titre: e.target.value })} /></Libelle>
            <Libelle t="Adresse de la page (minuscules et tirets)"><input required disabled={b.existe} className={`${champ} disabled:bg-gray-50`} value={b.slug} onChange={(e) => maj({ slug: e.target.value })} /></Libelle>
          </div>
          <Libelle t="Phrase d'accroche"><input className={champ} maxLength={400} value={b.description} onChange={(e) => maj({ description: e.target.value })} /></Libelle>
          <div className="grid sm:grid-cols-3 gap-3">
            <Libelle t="Lieu affiché"><input required className={champ} value={b.lieu} onChange={(e) => maj({ lieu: e.target.value })} /></Libelle>
            <Libelle t="Prix (FCFA)"><input required type="number" min={100} className={champ} value={b.prix} onChange={(e) => maj({ prix: e.target.value })} /></Libelle>
            <Libelle t="Nombre de places"><input required type="number" min={1} className={champ} value={b.places} onChange={(e) => maj({ places: e.target.value })} /></Libelle>
          </div>
          <div>
            <p className="text-sm font-semibold text-primary mb-2">Séances (heure du Bénin)</p>
            {b.seances.map((s, i) => (
              <div key={i} className="grid grid-cols-2 sm:grid-cols-[150px_110px_110px_1fr_auto] gap-2 mb-2">
                <input required type="date" aria-label={`Date de la séance ${i + 1}`} className={`${champ} col-span-2 sm:col-span-1`} value={s.jour} onChange={(e) => majSeance(i, { jour: e.target.value })} />
                <input required type="time" aria-label={`Début de la séance ${i + 1}`} className={champ} value={s.debut} onChange={(e) => majSeance(i, { debut: e.target.value })} />
                <input required type="time" aria-label={`Fin de la séance ${i + 1}`} className={champ} value={s.fin} onChange={(e) => majSeance(i, { fin: e.target.value })} />
                <input aria-label={`Sujet de la séance ${i + 1}`} placeholder="Sujet de la séance" className={champ} value={s.titre} onChange={(e) => majSeance(i, { titre: e.target.value })} />
                <button type="button" disabled={b.seances.length === 1} onClick={() => maj({ seances: b.seances.filter((_, j) => j !== i) })} className="text-sm text-gray-500 underline px-2 disabled:opacity-30">Retirer</button>
              </div>
            ))}
            <button type="button" onClick={() => maj({ seances: [...b.seances, { jour: "", debut: "19:00", fin: "21:00", titre: "" }] })} className="text-sm text-accent font-semibold">Ajouter une séance</button>
          </div>
          <div className="grid sm:grid-cols-[150px_110px_1fr] gap-3">
            <Libelle t="Clôture"><input type="date" className={champ} value={b.clotureJour} onChange={(e) => maj({ clotureJour: e.target.value })} /></Libelle>
            <Libelle t="À"><input type="time" className={champ} value={b.clotureHeure} onChange={(e) => maj({ clotureHeure: e.target.value })} /></Libelle>
            <Libelle t="Lien vidéo extérieur (vide : salle du site)"><input type="url" placeholder="https://" className={champ} value={b.lienVisio} onChange={(e) => maj({ lienVisio: e.target.value })} /></Libelle>
          </div>
          <label className="flex items-center gap-2 text-sm text-primary"><input type="checkbox" checked={!b.groupe} onChange={(e) => maj({ groupe: !e.target.checked })} /> Dans la salle vidéo, les participants ne voient que le formateur (ils entendent ceux qui parlent)</label>
          <label className="flex items-center gap-2 text-sm text-primary"><input type="checkbox" checked={b.isActive} onChange={(e) => maj({ isActive: e.target.checked })} /> Page visible et inscriptions ouvertes</label>
          <div className="flex gap-2">
            <button type="submit" disabled={occupe} className={`${bouton} bg-primary text-white`}>{occupe ? "Enregistrement…" : "Enregistrer"}</button>
            <button type="button" onClick={() => setB(null)} className={`${bouton} border border-gray-200 text-primary`}>Annuler</button>
          </div>
        </form>
      )}
    </section>
  );
}

function Libelle({ t, children }: { t: string; children: React.ReactNode }) {
  return <label className="block text-sm text-primary"><span className="block font-semibold mb-1">{t}</span>{children}</label>;
}
