/**
 * lib/prestations.ts — Règles communes du circuit « demande → devis → acompte → livraison → solde »
 *
 *  - confirmerPaiement : appelé par les webhooks FedaPay et Stripe (idempotent)
 *  - soldeRegle / livrableAccessible : les livrables ne sont ouverts qu'une fois le solde payé,
 *    sauf ceux de type APERCU (version provisoire envoyée pour relecture)
 *  - vueClient : retire les liens des livrables encore verrouillés avant de les envoyer au navigateur
 */
import type { Prisma } from "@prisma/client";
import { messageSysteme } from "@/lib/fil";
import { crediterMonteur, profilMonteur } from "@/lib/monteurs";
import { crediterAffilies } from "@/lib/affiliation";
import { offreDe } from "@/lib/offres";
import { lireTarifs } from "@/lib/reglages";
import prisma from "@/lib/prisma";
import { alerterEquipe } from "@/lib/alertes";
import { alerterEquipeWhatsApp } from "@/lib/whatsapp";
import { getPhaseTemplates } from "@/lib/service-templates";
import { sendCommandePayee, sendPaiementAdmin } from "@/lib/email";
import { nomService } from "@/lib/prestations-noms";
import { avertirClient } from "@/lib/notifications";

export const TYPE_APERCU = "APERCU";

type Montants = { amount: number; amountPaid: number };

/** Le client a-t-il tout payé ? (tolérance de 1 F sur les arrondis) */
export function soldeRegle(p: Montants) {
  return p.amount > 0 && p.amountPaid >= p.amount - 1;
}

export function livrableAccessible(l: { type: string; isAvailable: boolean }, p: Montants) {
  return l.isAvailable && (l.type === TYPE_APERCU || soldeRegle(p));
}

export { nomService } from "@/lib/prestations-noms";

/** Prépare une prestation pour l'espace client : liens des livrables verrouillés retirés. */
export function vueClient<T extends Montants & { livrables?: { type: string; isAvailable: boolean; url: string | null }[] }>(p: T) {
  if (!p.livrables) return p;
  return {
    ...p,
    livrables: p.livrables
      .filter((l) => l.isAvailable)
      .map((l) => (livrableAccessible(l, p) ? { ...l, verrouille: false } : { ...l, url: null, verrouille: true })),
  };
}

/** Exécute des envois de courriels et journalise les échecs (sans faire échouer la requête). */
export async function envoyer(label: string, envois: Promise<unknown>[]) {
  const r = await Promise.allSettled(envois);
  r.forEach((x, i) => {
    if (x.status === "rejected") console.error(`[e-mail ${label} #${i}]`, x.reason);
    else if ((x.value as { error?: unknown } | null)?.error) console.error(`[e-mail ${label} #${i}]`, (x.value as { error?: unknown }).error);
  });
}

const STATUTS_AVANT_DEMARRAGE = ["EN_ATTENTE", "DEVIS_ENVOYE", "EN_ATTENTE_PAIEMENT"];

/** Paiement refusé, annulé ou expiré : marqué « échoué » et signalé à l'équipe, une seule fois. */
export async function echecPaiement(paymentId: string, motif: string) {
  const { count } = await prisma.payment.updateMany({ where: { id: paymentId, status: "PENDING" }, data: { status: "FAILED" } });
  if (!count) return;
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { prestation: { include: { client: { select: { name: true, email: true, phone: true } }, service: { select: { title: true } } } } },
  });
  if (!payment) return;
  const p = payment.prestation;
  const client = p.client.name ?? p.client.email ?? "Client";
  const telephone = p.phone ?? p.client.phone;
  const montant = `${Math.round(payment.amount).toLocaleString("fr-FR")} FCFA`;
  await alerterEquipe({
    type: "PAIEMENT", titre: `Paiement non abouti — ${client}`,
    texte: `${nomService(p)} (${montant}) : ${motif}.${telephone ? ` Appelez le client au ${telephone}.` : ""}`,
    lignes: [["Client", client], ["Téléphone", telephone ?? "non renseigné"], ["E-mail", p.client.email ?? "non renseigné"], ["Service", nomService(p)], ["Montant", montant]],
    lien: "/dashboard/admin/prestations", repondreA: p.client.email ?? undefined,
  });
}

/**
 * Confirme un paiement vérifié auprès du prestataire. Idempotent : un second appel ne fait rien.
 * L'acompte fait démarrer les travaux (EN_COURS + phases types) ; le solde ne change pas l'étape en cours.
 */
export async function confirmerPaiement(paymentId: string) {
  const res = await prisma.payment.updateMany({ where: { id: paymentId, status: { not: "COMPLETED" } }, data: { status: "COMPLETED" } });
  if (res.count === 0) return false; // déjà traité

  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { prestation: true } });
  const p = payment.prestation;
  const demarrage = STATUTS_AVANT_DEMARRAGE.includes(p.status);

  const maj = await prisma.prestation.update({
    where: { id: p.id },
    data: {
      amountPaid: { increment: payment.amount },
      ...(demarrage ? { status: "EN_COURS" as const, startDate: new Date() } : {}),
    },
    include: { client: { select: { name: true, email: true } }, service: { select: { title: true } } },
  });

  if (demarrage && (await prisma.prestationPhase.count({ where: { prestationId: p.id } })) === 0) {
    // Étapes du plan joint au devis (devis automatique ou devis de l'admin), sinon modèle du domaine
    const duPlan = ((p.plan as { phases?: { title?: string; description?: string; order?: number }[] } | null)?.phases ?? [])
      .filter((x) => x?.title?.trim())
      .map((x, i) => ({ title: x.title!.trim().slice(0, 200), description: x.description ?? "", order: i }));
    const templates = duPlan.length ? duPlan : getPhaseTemplates(p.sector ?? null);
    if (templates.length > 0) {
      await prisma.prestationPhase.createMany({
        data: templates.map((t) => ({
          prestationId: p.id, title: t.title, description: t.description, order: t.order,
          status: t.order === 0 ? "IN_PROGRESS" : "PENDING", progress: 0,
        })),
      });
    }
  }

  // Monteur indépendant chargé du dossier : sa part du paiement (après commission SHIFT UP)
  const { commissionMonteurs } = await lireTarifs();
  // Personne qui a amené ce client : sa commission (sur la part de SHIFT UP si un indépendant traite le dossier)
  const independant = p.assignedToId ? (await profilMonteur(p.assignedToId))?.type === "INDEPENDANT" : false;
  const offre = offreDe(p.customFields);
  const affilie = offre
    ? await crediterAffilies(payment, p, 1, offre.affiliation)
    : await crediterAffilies(payment, p, independant ? commissionMonteurs : 1);
  // Offre à prix fixe : la part de l'affilié est offerte par le prestataire, en plus de celle de SHIFT UP
  await crediterMonteur(payment.id, p.id, p.assignedToId, payment.amount, commissionMonteurs + (offre ? affilie : 0));
  if (offre && demarrage && p.assignedToId) {
    const m = await prisma.user.findUnique({ where: { id: p.assignedToId }, select: { name: true, email: true } });
    if (m?.email) await sendCommandePayee({ to: m.email, name: m.name ?? "", client: maj.client.name ?? "Un client", titre: nomService(maj), montant: payment.amount, prestationId: p.id }).catch(() => {});
  }

  await prisma.auditLog.create({
    data: {
      userId: payment.userId, action: "PAYMENT_COMPLETED", entity: "Payment", entityId: payment.id,
      details: { amount: payment.amount, provider: payment.provider, reference: payment.reference },
    },
  });

  await envoyer("paiement", [
    sendPaiementAdmin({
      clientName: maj.client.name ?? maj.client.email ?? "Client", clientEmail: maj.client.email ?? "",
      serviceName: nomService(maj), montant: payment.amount, total: maj.amount, paye: maj.amountPaid, prestationId: p.id,
    }),
    alerterEquipeWhatsApp("Paiement reçu", `${maj.client.name ?? maj.client.email ?? "Client"} — ${Math.round(payment.amount).toLocaleString("fr-FR")} F — ${nomService(maj)}`),
  ]);
  const montant = `${Math.round(payment.amount).toLocaleString("fr-FR")} F`;
  const reste = Math.max(0, maj.amount - maj.amountPaid);
  // Solde réglé après la livraison : le dossier est clos et les fichiers débloqués (révision incluse 48 h)
  if (!demarrage && reste <= 1 && (maj.status === "LIVRAISON" || maj.status === "REVISION")) {
    const cf = (maj.customFields ?? {}) as Record<string, unknown>;
    await prisma.prestation.update({
      where: { id: p.id },
      data: { status: "TERMINEE", endDate: new Date(), customFields: { ...cf, soldeLe: new Date().toISOString() } as Prisma.InputJsonValue },
    });
  }
  await messageSysteme(p.id, demarrage
    ? offre && reste <= 1 ? "Commande payée. Le prestataire commence le travail." : "L'acompte a été reçu. Le monteur commence le travail."
    : reste <= 1 ? "Solde réglé avec succès. Vos fichiers sont débloqués !" : `Paiement de ${montant} reçu.`, payment.userId);
  await avertirClient(p.id, "PAIEMENT", "Paiement reçu",
    offre && demarrage && reste <= 1
      ? `Nous avons bien reçu votre paiement de ${montant}. Le prestataire commence : vous pouvez suivre chaque étape dans votre espace.`
      : demarrage
      ? `Nous avons bien reçu votre acompte de ${montant}. Les travaux démarrent : vous pouvez suivre chaque étape dans votre espace.`
      : reste > 1
        ? `Nous avons bien reçu votre paiement de ${montant}. Il reste ${Math.round(reste).toLocaleString("fr-FR")} F à régler.`
        : `Nous avons bien reçu votre paiement de ${montant}. Votre prestation est entièrement réglée : les livrables sont téléchargeables.`);
  return true;
}
