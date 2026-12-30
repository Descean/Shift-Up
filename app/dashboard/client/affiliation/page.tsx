"use client";

/** Affiliation : conditions, lien à partager, commissions sur les dossiers payés, demandes de versement. */
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { dateFr } from "@/components/espace/elements";
import { CONDITIONS, partager, type ReglesAffiliation } from "@/lib/affiliation-regles";

type Donnees = {
  regles: ReglesAffiliation; accepte: boolean; lien: string | null;
  solde: { attente: number; verse: number; disponible: number };
  gains: { date: string; niveau: 1 | 2; montant: number; taux: number; etat: "attente" | "disponible" | "annule"; qui: string }[];
  amenes: { nom: string; date: string; gain: number }[];
  versements: { id: string; date: string; montant: number; statut: string; note: string | null }[];
};
const F = (n: number) => `${Math.round(n).toLocaleString("fr-FR")}\u00a0F`;
const ETATS = { attente: "Dossier en cours", disponible: "Disponible", annule: "Dossier annulé" };
const STATUTS: Record<string, string> = { PENDING: "Demandé", PROCESSING: "En cours", PAID: "Versé", REJECTED: "Refusé" };
const carte = "rounded-2xl border border-su-lavande bg-white p-5 shadow-sm";
const champ = "w-full rounded-xl border border-su-lavande px-3 py-2.5 text-sm";
const bouton = "rounded-xl bg-su-nuit px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50";

export default function Affiliation() {
  const [d, setD] = useState<Donnees | null>(null);
  const [erreur, setErreur] = useState(false);
  const [lu, setLu] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [v, setV] = useState({ montant: "", operateur: "MTN_MOMO", numero: "" });

  const charger = useCallback(() => fetch("/api/client/affiliation").then((r) => (r.ok ? r.json() : Promise.reject())).then((x) => { setD(x); setErreur(false); }).catch(() => setErreur(true)), []);
  useEffect(() => { void charger(); }, [charger]);

  async function envoyer(corps: unknown, succes: string) {
    setEnvoi(true);
    try {
      const r = await fetch("/api/client/affiliation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
      if (!r.ok) { toast.error((await r.json().catch(() => ({}))).error ?? "Demande impossible."); return; }
      toast.success(succes); setV((x) => ({ ...x, montant: "" })); await charger();
    } catch { toast.error("Connexion interrompue. Réessayez."); } finally { setEnvoi(false); }
  }

  if (erreur && !d) return <div className={`${carte} mx-auto max-w-4xl text-sm text-gray-700`}>L&apos;affiliation ne s&apos;affiche pas. <button type="button" onClick={() => void charger()} className="font-semibold text-su-bleu underline">Réessayer</button></div>;
  if (!d) return <div className="mx-auto h-80 max-w-4xl animate-pulse rounded-2xl bg-white" />;

  const { regles } = d;
  const message = d.lien ? `Bonjour. SHIFT UP monte les dossiers d'appels d'offres. Si votre entreprise veut soumissionner, déposez votre dossier ici : ${d.lien}` : "";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="border-b border-su-lavande pb-5">
        <h1 className="text-2xl font-bold text-su-nuit">Affiliation</h1>
        <p className="mt-1 text-sm text-gray-600">Une entreprise que vous connaissez veut soumissionner ? Envoyez-lui votre lien. Vous recevez une part des frais de montage qu&apos;elle paie, sur chacun de ses dossiers.</p>
      </div>

      {!regles.actif && <p className={`${carte} text-sm text-gray-700`}>L&apos;affiliation est fermée pour le moment. Les commissions déjà acquises restent à vous.</p>}

      {regles.actif && !d.accepte && (
        <div className={carte}>
          <h2 className="font-bold text-su-nuit">Avant de recevoir votre lien</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-gray-700">{CONDITIONS.map((c) => <li key={c}>{c}</li>)}</ul>
          <label className="mt-4 flex items-start gap-2 text-sm text-su-nuit"><input type="checkbox" className="mt-1" checked={lu} onChange={(e) => setLu(e.target.checked)} /> J&apos;ai lu ces conditions et je les accepte.</label>
          <button type="button" disabled={!lu || envoi} onClick={() => envoyer({ action: "accepter" }, "Votre lien est prêt.")} className={`${bouton} mt-4`}>Obtenir mon lien</button>
        </div>
      )}

      {regles.actif && d.lien && (
        <div className={carte}>
          <h2 className="font-bold text-su-nuit">Votre lien</h2>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input readOnly value={d.lien} aria-label="Votre lien d'affiliation" className={`${champ} min-w-0 flex-1 bg-su-brume/40`} />
            <button type="button" className={bouton} onClick={() => navigator.clipboard.writeText(d.lien!).then(() => toast.success("Lien copié."), () => toast.error("Copie impossible : sélectionnez le lien."))}>Copier</button>
            <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={`${bouton} text-center`}>Envoyer par WhatsApp</a>
          </div>
          <p className="mt-2 text-xs text-gray-600">Votre contact ouvre le lien, puis crée son compte dans les 90 jours avec le même téléphone ou le même ordinateur.</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {([["Dossiers en cours", d.solde.attente], ["Disponible", d.solde.disponible], ["Déjà versé ou demandé", d.solde.verse]] as const).map(([l, n]) => (
          <div key={l} className={carte}><p className="text-sm text-gray-600">{l}</p><p className="mt-1 text-2xl font-extrabold text-su-nuit">{F(n)}</p></div>
        ))}
      </div>

      <div className={carte}>
        <h2 className="font-bold text-su-nuit">Votre commission selon le dossier</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left align-top text-sm text-gray-700">
            <thead><tr className="border-b border-su-lavande text-su-nuit"><th className="py-2 pr-3 font-semibold">Frais de montage</th><th className="py-2 pr-3 font-semibold">Vous avez amené le client</th><th className="py-2 font-semibold">Amené par une personne que vous avez invitée</th></tr></thead>
            <tbody>
              {regles.tranches.map((t, i) => {
                const fin = regles.tranches[i + 1]?.des, ex = t.des || Math.min(50_000, fin ?? 50_000), p = partager(regles, ex, ex);
                const pc = (x: number) => `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
                return (
                  <tr key={t.des} className="border-b border-su-lavande/60 last:border-0">
                    <td className="py-2 pr-3">{t.des ? (fin ? `De ${F(t.des)} à moins de ${F(fin)}` : `${F(t.des)} et plus`) : fin ? `Moins de ${F(fin)}` : "Tous les dossiers"}</td>
                    <td className="py-2 pr-3"><strong>{pc(t.taux * (1 - regles.partParrain))}</strong><span className="hidden sm:inline">, soit</span> <span className="block sm:inline">{F(p.direct)} pour {F(ex)}</span></td>
                    <td className="py-2"><strong>{pc(t.taux * regles.partParrain)}</strong><span className="hidden sm:inline">, soit</span> <span className="block sm:inline">{F(p.parrain)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-gray-600">Quand un monteur indépendant traite le dossier, ces taux s&apos;appliquent à la part qui revient à SHIFT UP.</p>
      </div>

      {(d.solde.disponible > 0 || d.versements.length > 0) && (
        <div className={carte}>
          <h2 className="font-bold text-su-nuit">Recevoir votre argent</h2>
          <p className="mt-0.5 text-xs text-gray-600">Minimum {F(regles.minimum)}, par Mobile Money.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <input inputMode="numeric" aria-label="Montant" value={v.montant} onChange={(e) => setV({ ...v, montant: e.target.value.replace(/\D/g, "") })} placeholder="Montant" className={champ} />
            <select aria-label="Opérateur" value={v.operateur} onChange={(e) => setV({ ...v, operateur: e.target.value })} className={champ}><option value="MTN_MOMO">MTN MoMo</option><option value="MOOV_MONEY">Moov Money</option><option value="CELTIIS">Celtiis Cash</option></select>
            <input type="tel" aria-label="Numéro Mobile Money" value={v.numero} onChange={(e) => setV({ ...v, numero: e.target.value })} placeholder="01 XX XX XX XX" className={champ} />
            <button type="button" disabled={envoi || !v.montant || !v.numero} onClick={() => envoyer({ action: "verser", montant: Number(v.montant), operateur: v.operateur, numero: v.numero }, "Demande envoyée.")} className={bouton}>Demander</button>
          </div>
          <ul className="mt-3 divide-y divide-su-lavande text-sm">{d.versements.map((x) => <li key={x.id} className="flex justify-between gap-3 py-2 text-gray-700"><span>{dateFr(x.date)} · {F(x.montant)}{x.note && ` · ${x.note}`}</span><span className="font-semibold">{STATUTS[x.statut] ?? x.statut}</span></li>)}</ul>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className={carte}>
          <h2 className="font-bold text-su-nuit">Commissions</h2>
          <ul className="mt-2 divide-y divide-su-lavande text-sm">
            {!d.gains.length && <li className="py-4 text-gray-600">Aucune commission pour l&apos;instant.</li>}
            {d.gains.map((g, i) => <li key={i} className="flex justify-between gap-3 py-2.5"><span className="text-gray-700">{g.qui}<span className="block text-xs text-gray-600">{dateFr(g.date)} · {ETATS[g.etat]}</span></span><span className={`whitespace-nowrap font-bold ${g.etat === "annule" ? "text-gray-500 line-through" : "text-su-nuit"}`}>{F(g.montant)}</span></li>)}
          </ul>
        </div>
        <div className={carte}>
          <h2 className="font-bold text-su-nuit">Clients amenés ({d.amenes.length})</h2>
          <ul className="mt-2 divide-y divide-su-lavande text-sm">
            {!d.amenes.length && <li className="py-4 text-gray-600">Personne ne s&apos;est encore inscrit avec votre lien.</li>}
            {d.amenes.map((a, i) => <li key={i} className="flex justify-between gap-3 py-2.5"><span className="text-gray-700">{a.nom}<span className="block text-xs text-gray-600">Inscrit le {dateFr(a.date)}</span></span><span className="font-semibold text-su-nuit">{a.gain ? F(a.gain) : "Pas encore de dossier payé"}</span></li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
