import crypto from "crypto";
import prisma from "@/lib/prisma";
import { cleSession, dateSeance, schemaSession, FUSEAU, type SessionFormation } from "@/lib/formations";
import { sendFormationReceipt, sendFormationInscriptionAdmin, sendFormationLien } from "@/lib/email";
import { alerterEquipe } from "@/lib/alertes";
import { alerterEquipeWhatsApp, envoyerModele } from "@/lib/whatsapp";

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.shiftup.bj").replace(/\/$/, "");

export async function lireSession(slug: string): Promise<SessionFormation | null> {
  const r = await prisma.reglage.findUnique({ where: { cle: cleSession(slug) } }).catch(() => null);
  const p = schemaSession.safeParse(r?.valeur);
  return p.success ? p.data : null;
}

/** Statut réel d'une transaction, lu chez FedaPay (jamais dans l'URL ni dans le corps d'un webhook). */
export async function transactionFedaPay(id: string): Promise<{ status: string; amount: number } | null> {
  const base = process.env.FEDAPAY_ENVIRONMENT === "live" ? "https://api.fedapay.com" : "https://sandbox-api.fedapay.com";
  const r = await fetch(`${base}/v1/transactions/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${process.env.FEDAPAY_SECRET_KEY}` } });
  if (!r.ok) return null;
  const tx = (await r.json())["v1/transaction"];
  return tx ? { status: String(tx.status ?? ""), amount: Number(tx.amount ?? 0) } : null;
}

/** « transferred » : payé, puis reversé sur le compte de SHIFT UP. */
export const PAYES = ["approved", "transferred"];
const ECHOUES: Record<string, string> = {
  canceled: "le paiement a été annulé avant la fin",
  declined: "le paiement a été refusé par l'opérateur",
  expired: "le délai de paiement est dépassé",
};
export const motifEchec = (statut: string): string | undefined => ECHOUES[statut];

/** Signature FedaPay : en-tête « t=<horodatage>,s=<hmac> », HMAC-SHA256 de « horodatage.corps ». */
export function signatureFedaPayValide(brut: string, entete: string | null, secret: string, tolerance = 300) {
  const parts = (entete ?? "").split(",").map((x) => x.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  if (!t || !/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > tolerance) return false;
  const attendu = Buffer.from(crypto.createHmac("sha256", secret).update(`${t}.${brut}`, "utf8").digest("hex"));
  return parts.some(([k, v]) => {
    const recu = Buffer.from(v ?? "");
    return k === "s" && recu.length === attendu.length && crypto.timingSafeEqual(recu, attendu);
  });
}

type InscriptionComplete = NonNullable<Awaited<ReturnType<typeof chargerInscription>>>;
const chargerInscription = (id: string) => prisma.formationInscription.findUnique({ where: { id }, include: { formation: true } });

/**
 * Confirme une inscription payée et prévient le participant et l'équipe, une seule fois
 * même si le retour du navigateur et le webhook FedaPay arrivent en même temps.
 */
export async function confirmerInscription(id: string) {
  const { count } = await prisma.formationInscription.updateMany({
    where: { id, status: { not: "PAIEMENT_CONFIRME" } },
    data: { status: "PAIEMENT_CONFIRME" },
  });
  const ins = await chargerInscription(id);
  if (count && ins) await notifierInscrit(ins, true);
  return ins;
}

type Coordonnees = { prenom: string; nom: string; email: string; telephone: string; reference: string; montantPaye: number };
const lignesInscrit = (i: Coordonnees, formation: string): [string, string][] => [
  ["Participant", `${i.prenom} ${i.nom}`], ["Téléphone", i.telephone], ["E-mail", i.email],
  ["Formation", formation], ["Montant", `${i.montantPaye.toLocaleString("fr-FR")} FCFA`], ["Référence", i.reference],
];

/** Prévient l'équipe dès qu'une personne remplit le formulaire, avant même qu'elle ait payé. */
export function signalerInscription(i: Coordonnees, formation: string) {
  return alerterEquipe({
    type: "DEMANDE", titre: `Inscription commencée — ${i.prenom} ${i.nom}`,
    texte: `${i.prenom} ${i.nom} (${i.telephone}) s'inscrit à « ${formation} » et arrive sur la page de paiement.`,
    lignes: lignesInscrit(i, formation), lien: "/dashboard/admin/formations", repondreA: i.email,
  });
}

/** Prévient l'équipe d'un paiement qui n'a pas abouti, avec de quoi rappeler la personne. */
export function signalerEchec(i: Coordonnees, formation: string, motif: string) {
  return alerterEquipe({
    type: "PAIEMENT", titre: `Paiement non abouti — ${i.prenom} ${i.nom}`,
    texte: `Inscription à « ${formation} » : ${motif}. Appelez ${i.prenom} ${i.nom} au ${i.telephone} pour savoir ce qui l'a bloqué.`,
    lignes: lignesInscrit(i, formation), lien: "/dashboard/admin/formations", repondreA: i.email,
  });
}

/**
 * Paiement échoué : l'inscription passe en « Annulée » et l'équipe est prévenue, une seule fois.
 * Si la personne réussit ensuite à payer, confirmerInscription la rétablit.
 */
export async function echecInscription(id: string, motif: string) {
  const { count } = await prisma.formationInscription.updateMany({ where: { id, status: "EN_ATTENTE_PAIEMENT" }, data: { status: "ANNULEE" } });
  if (!count) return;
  const ins = await chargerInscription(id);
  if (ins) await signalerEchec(ins, ins.formation.titre, motif);
}

/**
 * Rattrapage quotidien : relit chez FedaPay les inscriptions restées « en attente », au cas où
 * le webhook n'est pas arrivé (paiement reçu ou échoué sans que le site l'ait su).
 */
export async function rattraperInscriptions() {
  const maintenant = Date.now();
  const attente = await prisma.formationInscription.findMany({
    where: { status: "EN_ATTENTE_PAIEMENT", transactionRef: { not: null }, createdAt: { gte: new Date(maintenant - 30 * 86_400_000), lte: new Date(maintenant - 30 * 60_000) } },
    select: { transactionRef: true }, orderBy: { createdAt: "desc" }, take: 100,
  });
  let relues = 0;
  for (const { transactionRef } of attente) {
    try { if ((await confirmerParTransaction(transactionRef!)) === "traitee") relues++; }
    catch (e) { console.error("[formations] rattrapage", transactionRef, e); }
  }
  return { enAttente: attente.length, relues };
}

/**
 * Événement FedaPay reçu par un webhook : met à jour l'inscription liée à la transaction, s'il y en a une.
 * « inconnue » : la transaction ne concerne pas une formation ; « indisponible » : FedaPay doit réessayer.
 */
export async function confirmerParTransaction(id: string): Promise<"inconnue" | "traitee" | "indisponible"> {
  const ins = await prisma.formationInscription.findFirst({ where: { transactionRef: id } });
  if (!ins) return "inconnue";
  if (ins.status === "PAIEMENT_CONFIRME") return "traitee";
  const tx = await transactionFedaPay(id);
  if (!tx) return "indisponible";
  const motif = motifEchec(tx.status);
  if (PAYES.includes(tx.status) && tx.amount >= ins.montantPaye) await confirmerInscription(ins.id);
  else if (motif) await echecInscription(ins.id, motif);
  return "traitee";
}

async function notifierInscrit(ins: InscriptionComplete, avecEquipe: boolean) {
  const f = ins.formation;
  const session = await lireSession(f.slug);
  const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: FUSEAU });
  const seances = session?.seances.map((s) => ({ date: dateSeance(s), titre: s.titre }));
  const envois: Promise<unknown>[] = [
    sendFormationReceipt({
      to: ins.email, prenom: ins.prenom, nom: ins.nom, formation: f.titre,
      dateDebut: fmt.format(f.dateDebut), dateFin: fmt.format(f.dateFin), lieu: f.lieu,
      prixFCFA: ins.montantPaye || f.prixFCFA, reference: ins.reference, methodePaiement: ins.methodePaiement,
      enLigne: session?.enLigne, seances, lienVisio: session?.lienVisio,
    }),
  ];
  if (session?.enLigne) envois.push(whatsappInscrit(ins, session));
  if (avecEquipe) {
    envois.push(
      sendFormationInscriptionAdmin({
        prenom: ins.prenom, nom: ins.nom, email: ins.email, telephone: ins.telephone, formation: f.titre,
        reference: ins.reference, structure: ins.structure, secteur: ins.secteur, methodePaiement: ins.methodePaiement,
      }),
      alerterEquipeWhatsApp("Inscription payée", `${ins.prenom} ${ins.nom} — ${f.titre}`, "/dashboard/admin/formations"),
    );
  }
  const r = await Promise.allSettled(envois);
  r.forEach((x) => x.status === "rejected" && console.error("[formations] envoi", x.reason));
}

function whatsappInscrit(ins: InscriptionComplete, session: SessionFormation) {
  const prochaine = session.seances.find((s) => new Date(s.fin).getTime() > Date.now()) ?? session.seances[0];
  return envoyerModele(ins.telephone, "shiftup_formation", [
    ins.prenom, ins.formation.titre, dateSeance(prochaine), session.lienVisio || `${APP_URL}/formations/${ins.formation.slug}`,
  ]);
}

/** Envoie (ou renvoie) le lien de visioconférence à tous les inscrits payés. */
export async function envoyerLienAuxInscrits(slug: string) {
  const session = await lireSession(slug);
  if (!session?.lienVisio) return { erreur: "Enregistrez d'abord le lien de visioconférence." };
  const inscrits = await prisma.formationInscription.findMany({ where: { formation: { slug }, status: "PAIEMENT_CONFIRME" }, include: { formation: true } });
  let courriels = 0, whatsapp = 0;
  for (const ins of inscrits) {
    const [c, w] = await Promise.allSettled([
      sendFormationLien({ to: ins.email, prenom: ins.prenom, formation: ins.formation.titre, lienVisio: session.lienVisio, seances: session.seances.map((s) => ({ date: dateSeance(s), titre: s.titre })) }),
      whatsappInscrit(ins, session),
    ]);
    if (c.status === "fulfilled" && !c.value.error) courriels++;
    if (w.status === "fulfilled" && w.value.ok) whatsapp++;
  }
  return { inscrits: inscrits.length, courriels, whatsapp };
}
