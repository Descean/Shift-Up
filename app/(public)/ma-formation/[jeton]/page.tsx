import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dateHeure, dateSeance, fcfa, FUSEAU, MARGE_SALLE, seanceCourante } from "@/lib/formations";
import { lireJetonFormation } from "@/lib/formations-acces";
import { chargerInscription, lireSession, resteDu } from "@/lib/formations-serveur";
import MaFormation from "./MaFormation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ma formation", robots: { index: false, follow: false } };

type Props = { params: Promise<{ jeton: string }>; searchParams: Promise<{ paye?: string; solde?: string }> };

function instant() {
  return Date.now();
}

/** Espace personnel d'un inscrit : solde à payer, dates des séances et entrée dans la salle vidéo. */
export default async function PageMaFormation({ params, searchParams }: Props) {
  const [{ jeton }, sp] = await Promise.all([params, searchParams]);
  const id = lireJetonFormation(decodeURIComponent(jeton));
  const ins = id ? await chargerInscription(id) : null;
  if (!ins || ins.status !== "PAIEMENT_CONFIRME") notFound();

  const f = ins.formation, maintenant = instant();
  const [session, reste] = await Promise.all([lireSession(f.slug), resteDu(ins)]);
  const s = session ? seanceCourante(session, maintenant) : null;
  const jour = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: FUSEAU });

  return (
    <MaFormation
      jeton={jeton}
      f={{
        titre: f.titre, lieu: f.lieu, prenom: ins.prenom, reference: ins.reference,
        paye: fcfa(ins.montantPaye), reste: reste > 0 ? fcfa(reste) : null,
        enLigne: session?.enLigne ?? false,
        dates: `du ${jour.format(f.dateDebut)} au ${jour.format(f.dateFin)}`,
        seances: (session?.seances ?? []).map((x) => ({ date: dateSeance(x), titre: x.titre, passee: new Date(x.fin).getTime() + MARGE_SALLE <= maintenant })),
        prochaine: s ? { titre: s.titre, date: dateSeance(s), ouvre: s.ouvre, ferme: s.ferme, ouverture: dateHeure(new Date(s.ouvre).toISOString()) } : null,
      }}
      avis={sp.solde === "paye" ? "solde" : sp.solde === "attente" && reste > 0 ? "attente" : sp.solde === "echec" && reste > 0 ? "echec" : sp.paye === "1" ? "inscrit" : null}
    />
  );
}
