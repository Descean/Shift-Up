import type { Metadata } from "next";
import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { lectureConnue } from "@/lib/avis-lecture";
import { accesDossier, COPIE_DOSSIER, lireLienDemande, retraitDossier } from "@/lib/avis-demande";
import { numeroInternational } from "@/lib/whatsapp-lien";
import CourrielDossier from "./CourrielDossier";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Demander le dossier", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ c?: string }> };

/** « 2290197000000 » → « +229 01 97 00 00 00 » */
function telephone(numero: string) {
  const n = numeroInternational(numero) ?? numero;
  return n.startsWith("229") ? `+229 ${n.slice(3).replace(/(\d{2})(?=\d)/g, "$1 ")}` : `+${n}`;
}

/** Demande du dossier d'appel à concurrence : le courriel à l'autorité est déjà écrit, le client l'envoie de sa boîte. */
export default async function PageDemandeDossier({ params, searchParams }: Props) {
  const [{ id }, { c }] = await Promise.all([params, searchParams]);
  const avis = await prisma.avisMarche.findUnique({ where: { id } });
  if (!avis) notFound();
  const lecture = (await lectureConnue(avis)) ?? null;
  const acces = accesDossier(avis, lecture);

  const convId = lireLienDemande(c, id);
  const conv = convId ? await prisma.conversationWhatsApp.findUnique({ where: { id: convId } }) : null;
  const client = conv?.userId ? await prisma.user.findUnique({ where: { id: conv.userId }, select: { name: true, clientProfile: { select: { companyName: true } } } }) : null;

  return (
    <CourrielDossier
      avis={{
        id: avis.id, reference: avis.reference, objet: avis.objet, autorite: avis.autorite,
        limite: avis.dateLimite?.toLocaleString("fr-FR", { timeZone: "Africa/Porto-Novo", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) ?? null,
        prix: lecture?.dossier.prix ?? null,
      }}
      courriel={acces.mode === "COURRIEL" ? acces.courriel : null}
      siteOfficiel={acces.mode === "EN_LIGNE" ? acces.url : null}
      retrait={retraitDossier(avis, lecture)}
      copie={COPIE_DOSSIER}
      depart={{ nom: client?.name ?? "", entreprise: client?.clientProfile?.companyName ?? "", telephone: conv ? telephone(conv.numero) : "" }}
    />
  );
}
