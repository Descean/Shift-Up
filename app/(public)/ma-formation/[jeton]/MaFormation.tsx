"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import SalleVideo from "@/components/formations/SalleVideo";

type Donnees = {
  titre: string; lieu: string; prenom: string; reference: string; paye: string; reste: string | null; enLigne: boolean; dates: string;
  seances: { date: string; titre: string; passee: boolean }[];
  prochaine: { titre: string; date: string; ouvre: number; ferme: number; ouverture: string } | null;
};
const AVIS = {
  inscrit: "Votre paiement est reçu et votre place est réservée. Gardez cette page : son lien vous a aussi été envoyé par e-mail.",
  solde: "Votre solde est reçu. Tout est payé.",
  attente: "Votre paiement est en cours de validation par l'opérateur. Ne payez pas une deuxième fois : cette page se met à jour dès qu'il est validé.",
  echec: "Le paiement n'a pas abouti. Vous pouvez recommencer.",
};
const bouton = "w-full sm:w-auto min-h-[52px] px-7 rounded-xl bg-primary text-white font-syne font-bold text-lg hover:bg-accent transition-colors disabled:opacity-60";

export default function MaFormation({ jeton, f, avis }: { jeton: string; f: Donnees; avis: keyof typeof AVIS | null }) {
  const router = useRouter();
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState("");
  const [dedans, setDedans] = useState(false);
  const [maintenant, setMaintenant] = useState<number | null>(null);

  // La salle s'ouvre toute seule à l'heure, et un paiement validé apparaît sans recharger la page
  useEffect(() => {
    const t = setInterval(() => setMaintenant(Date.now()), 10_000);
    const premier = setTimeout(() => setMaintenant(Date.now()), 0);
    return () => { clearInterval(t); clearTimeout(premier); };
  }, []);
  useEffect(() => {
    if (avis !== "attente") return;
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [avis, router]);

  const p = f.prochaine;
  const ouverte = Boolean(p && maintenant && maintenant >= p.ouvre && maintenant < p.ferme);

  async function payer() {
    setOccupe(true); setErreur("");
    try {
      const r = await fetch("/api/formations/solde", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jeton }) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "Le paiement n'a pas pu s'ouvrir.");
      if (x.url) { window.location.href = x.url; return; }
      router.refresh(); setOccupe(false); // déjà payé
    } catch (e) {
      setErreur((e as Error).message); setOccupe(false);
    }
  }

  return (
    <div className="min-h-screen bg-paper">
      <section className="bg-primary pt-32 pb-12">
        <div className="container-custom max-w-3xl">
          <h1 className="font-syne font-black text-3xl sm:text-5xl text-white leading-tight text-balance">{f.titre}</h1>
          <p className="text-white/75 text-lg mt-3">Bonjour {f.prenom}, voici votre espace de formation.</p>
        </div>
      </section>

      <div className="container-custom max-w-3xl py-10 space-y-10">
        {avis && <p role="status" className="border border-gray-300 bg-white rounded-xl p-4 text-gray-700 leading-relaxed">{AVIS[avis]}</p>}

        {f.reste ? (
          <section>
            <h2 className="font-syne font-bold text-2xl text-primary">Il reste {f.reste} à payer</h2>
            <p className="text-gray-700 mt-2 mb-5 leading-relaxed">
              Vous avez payé {f.paye}. {f.enLigne ? "L'accès à la salle vidéo s'ouvre ici dès que le solde est réglé." : "Réglez le solde avant le premier jour."}
            </p>
            {avis !== "attente" && <button type="button" onClick={payer} disabled={occupe} className={bouton}>{occupe ? "Ouverture du paiement…" : `Payer ${f.reste}`}</button>}
          </section>
        ) : f.enLigne && (
          <section>
            {p ? (
              <>
                <h2 className="font-syne font-bold text-2xl text-primary">{ouverte ? "La salle est ouverte" : "Prochaine séance"}</h2>
                <p className="text-gray-700 mt-2 leading-relaxed">{p.titre && <strong className="block text-primary">{p.titre}</strong>}<span className="block first-letter:uppercase">{p.date}</span></p>
                <div className="mt-5">
                  {ouverte
                    ? <button type="button" onClick={() => setDedans(true)} className={bouton}><i className="fas fa-video mr-2.5" aria-hidden />Entrer dans la salle</button>
                    : <p className="text-primary font-semibold">La salle ouvre ici {p.ouverture}.</p>}
                </div>
                <p className="text-sm text-gray-600 mt-5 leading-relaxed">Rien à installer : ouvrez cette page dans Chrome ou Safari, sur ordinateur ou téléphone. Un ordinateur est plus confortable pour suivre l&apos;écran du formateur. Si votre connexion est faible, laissez votre caméra coupée.</p>
              </>
            ) : <h2 className="font-syne font-bold text-2xl text-primary">Toutes les séances sont terminées</h2>}
          </section>
        )}
        {erreur && <p role="alert" className="text-red-700">{erreur}</p>}

        {f.seances.length > 0 ? (
          <section>
            <h2 className="font-syne font-bold text-2xl text-primary mb-5">Vos séances</h2>
            <ol className="space-y-5">
              {f.seances.map((x, i) => (
                <li key={x.date} className={`flex gap-4 ${x.passee ? "opacity-60" : ""}`}>
                  <span className="w-10 h-10 rounded-xl bg-su-lavande text-primary font-bold flex items-center justify-center flex-shrink-0">{x.passee ? <i className="fas fa-check" aria-label="Terminée" /> : i + 1}</span>
                  <span><strong className="block text-primary">{x.titre || `Séance ${i + 1}`}</strong><span className="block text-sm text-gray-600 mt-0.5 first-letter:uppercase">{x.date}</span></span>
                </li>
              ))}
            </ol>
            <p className="text-sm text-gray-600 mt-5">Heure du Bénin.</p>
          </section>
        ) : <p className="text-gray-700">{f.lieu}, {f.dates}.</p>}

        <p className="text-sm text-gray-600 leading-relaxed border-t border-gray-200 pt-6">
          Numéro d&apos;inscription : <strong className="font-mono text-primary">{f.reference}</strong>. Ce lien est à votre nom, ne le partagez pas : si une autre personne entre avec, vous êtes déconnecté.{" "}
          <a href="https://wa.me/2290195035099" target="_blank" rel="noopener noreferrer" className="text-accent font-semibold underline">Besoin d&apos;aide ? Écrivez-nous sur WhatsApp</a>
        </p>
      </div>

      {dedans && <SalleVideo entree={{ jeton }} titre={f.titre} onQuitter={() => setDedans(false)} />}
    </div>
  );
}
