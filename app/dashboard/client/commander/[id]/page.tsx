import { notFound } from "next/navigation";
import Commande from "@/components/offres/Commande";
import { offrePublique } from "@/lib/offres";
import { ARCHITECTURE, resumeFiche } from "@/lib/offres-regles";

/** Commande d'une offre du catalogue (la connexion est demandée avant par proxy.ts). */
export default async function Commander({ params }: { params: Promise<{ id: string }> }) {
  const o = await offrePublique((await params).id);
  if (!o) notFound();
  return <Commande id={o.id} titre={o.title} prix={o.priceMin} auteur={o.auteur} delai={o.duration} compris={o.complement.compris} plan={o.category === ARCHITECTURE} fiche={resumeFiche(o.complement.fiche)} />;
}
