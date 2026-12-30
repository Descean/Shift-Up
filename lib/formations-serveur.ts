import crypto from "crypto";
import prisma from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { cleSession, dateSeance, fcfa, schemaSession, FUSEAU, type SessionFormation } from "@/lib/formations";
import { jetonFormation, lienFormation } from "@/lib/formations-acces";
import { sendFormationReceipt, sendFormationInscriptionAdmin, sendFormationLien, sendFormationSolde } from "@/lib/email";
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

/** Crée une transaction FedaPay et renvoie l'adresse de sa page de paiement. */
export async function creerTransactionFedaPay({ description, montant, retour, personne }: {
  description: string; montant: number; retour: string; personne: { prenom: string; nom: string; email: string; telephone: string };
}): Promise<{ id: string; url: string } | { erreur: string }> {
  const base = process.env.FEDAPAY_ENVIRONMENT === "live" ? "https://api.fedapay.com" : "https://sandbox-api.fedapay.com";
  const [firstname, ...suite] = `${personne.prenom} ${personne.nom}`.split(" ");
  const r = await fetch(`${base}/v1/transactions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.FEDAPAY_SECRET_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      description, amount: montant, currency: { iso: "XOF" }, callback_url: retour,
      customer: { email: personne.email, firstname, lastname: suite.join(" ") || firstname, phone_number: { number: personne.telephone, country: "BJ" } },
    }),
  });
  const x = await r.json().catch(() => ({}));
  const tx = x["v1/transaction"];
  if (r.ok && tx?.id && tx?.payment_url) return { id: String(tx.id), url: String(tx.payment_url) };
  console.error("FedaPay création:", r.status, JSON.stringify(x));
  return { erreur: x.message ?? "réponse incomplète" };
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
export const chargerInscription = (id: string) => prisma.formationInscription.findUnique({ where: { id }, include: { formation: true } });

// ─── Solde d'une inscription réservée avec un acompte ─────────────────────────
// Table Reglage, sans changement de schéma :
//   « formation-prix:<inscription> »  { prix }                              prix convenu à l'inscription
//   « formation-solde:<transaction> » { inscriptionId, montant, etat }      etat : attente | paye | echec
const clePrix = (id: string) => `formation-prix:${id}`;
const PREFIXE_SOLDE = "formation-solde:";
type Solde = { inscriptionId: string; montant: number; etat: "attente" | "paye" | "echec" };
type PourReste = { id: string; status: string; typeInscription: string; montantPaye: number; formation: { prixFCFA: number } };

/** Garde le prix convenu : un changement de tarif ne touche pas ceux qui ont déjà réservé. */
export const figerPrix = (inscriptionId: string, prix: number) =>
  prisma.reglage.create({ data: { cle: clePrix(inscriptionId), valeur: { prix } } });

/** Ce que chaque inscription doit encore, en FCFA (0 : tout est payé). */
export async function restesDus(liste: PourReste[]): Promise<Record<string, number>> {
  const acomptes = liste.filter((i) => i.typeInscription === "ACOMPTE");
  const prix = acomptes.length ? await prisma.reglage.findMany({ where: { cle: { in: acomptes.map((i) => clePrix(i.id)) } } }) : [];
  const convenu = new Map(prix.map((p) => [p.cle, Number((p.valeur as { prix?: number }).prix)]));
  return Object.fromEntries(liste.map((i) => [
    i.id, i.typeInscription === "ACOMPTE" ? Math.max(0, (convenu.get(clePrix(i.id)) || i.formation.prixFCFA) - i.montantPaye) : 0,
  ]));
}
export const resteDu = async (i: PourReste) => (await restesDus([i]))[i.id];

/** Ouvre le paiement du solde. Un paiement déjà fait mais pas encore signalé au site est d'abord enregistré. */
export async function ouvrirPaiementSolde(id: string): Promise<{ url: string } | { paye: true } | { erreur: string }> {
  const essais = await prisma.reglage.findMany({
    where: { cle: { startsWith: PREFIXE_SOLDE }, AND: [{ valeur: { path: ["inscriptionId"], equals: id } }, { valeur: { path: ["etat"], equals: "attente" } }] },
  });
  for (const e of essais) await verifierSolde(e.cle.slice(PREFIXE_SOLDE.length));

  const ins = await chargerInscription(id);
  if (!ins || ins.status !== "PAIEMENT_CONFIRME") return { erreur: "Cette inscription n'est pas confirmée." };
  const montant = await resteDu(ins);
  if (montant <= 0) return { paye: true };
  const tx = await creerTransactionFedaPay({
    description: `Solde : ${ins.formation.titre} — Réf. ${ins.reference}`, montant, personne: ins,
    retour: `${APP_URL}/api/formations/solde/retour?jeton=${jetonFormation(ins.id)}`,
  });
  if ("erreur" in tx) return { erreur: "La page de paiement n'a pas pu s'ouvrir. Réessayez dans un instant." };
  const valeur: Solde = { inscriptionId: ins.id, montant, etat: "attente" };
  await prisma.reglage.create({ data: { cle: `${PREFIXE_SOLDE}${tx.id}`, valeur } });
  return { url: tx.url };
}

/** Enregistre un solde reçu en main propre ou hors du site. */
export async function solderHorsLigne(id: string): Promise<boolean> {
  const ins = await chargerInscription(id);
  if (!ins || ins.status !== "PAIEMENT_CONFIRME") return false;
  const reste = await resteDu(ins);
  if (reste <= 0) return false;
  const { count } = await prisma.formationInscription.updateMany({ where: { id, montantPaye: ins.montantPaye }, data: { montantPaye: { increment: reste } } });
  if (count) await notifierSolde(id, reste, false);
  return count > 0;
}

/**
 * Relit chez FedaPay une transaction de solde et met à jour l'inscription.
 * Sans effet si elle est déjà enregistrée : le retour du navigateur et le webhook peuvent arriver ensemble.
 */
export async function verifierSolde(txId: string): Promise<"inconnue" | "paye" | "attente" | "echec" | "indisponible"> {
  const cle = `${PREFIXE_SOLDE}${txId}`;
  const solde = (await prisma.reglage.findUnique({ where: { cle } }))?.valeur as Solde | undefined;
  if (!solde) return "inconnue";
  if (solde.etat === "paye") return "paye";
  const tx = await transactionFedaPay(txId);
  if (!tx) return "indisponible";
  const pasEncorePaye: Prisma.ReglageWhereInput = { cle, NOT: { valeur: { path: ["etat"], equals: "paye" } } };

  if (PAYES.includes(tx.status) && tx.amount >= solde.montant) {
    const nouveau = await prisma.$transaction(async (t) => {
      const { count } = await t.reglage.updateMany({ where: pasEncorePaye, data: { valeur: { ...solde, etat: "paye" } } });
      if (count) await t.formationInscription.update({ where: { id: solde.inscriptionId }, data: { montantPaye: { increment: solde.montant } } });
      return count > 0;
    });
    if (nouveau) await notifierSolde(solde.inscriptionId, solde.montant, true);
    return "paye";
  }
  const motif = motifEchec(tx.status);
  if (!motif) return "attente";
  const { count } = await prisma.reglage.updateMany({ where: { cle, valeur: { path: ["etat"], equals: "attente" } }, data: { valeur: { ...solde, etat: "echec" } } });
  const ins = count ? await chargerInscription(solde.inscriptionId) : null;
  if (ins) {
    await alerterEquipe({
      type: "PAIEMENT", titre: `Solde non payé — ${ins.prenom} ${ins.nom}`,
      texte: `Solde de ${fcfa(solde.montant)} pour « ${ins.formation.titre} » : ${motif}. Appelez ${ins.prenom} ${ins.nom} au ${ins.telephone}.`,
      lignes: lignesInscrit({ ...ins, montantPaye: solde.montant }, ins.formation.titre), lien: "/dashboard/admin/formations", repondreA: ins.email,
    });
  }
  return "echec";
}

async function notifierSolde(id: string, montant: number, enLigne: boolean) {
  const ins = await chargerInscription(id);
  if (!ins) return;
  const session = await lireSession(ins.formation.slug);
  const prix = Number(((await prisma.reglage.findUnique({ where: { cle: clePrix(id) } }))?.valeur as { prix?: number } | undefined)?.prix) || ins.formation.prixFCFA;
  const double = enLigne && ins.montantPaye > prix;
  const r = await Promise.allSettled([
    sendFormationSolde({ to: ins.email, prenom: ins.prenom, formation: ins.formation.titre, montant, total: ins.montantPaye, reference: ins.reference, lien: lienFormation(id), enLigne: session?.enLigne ?? false }),
    ...(enLigne ? [alerterEquipe({
      type: "PAIEMENT", titre: `${double ? "Solde payé deux fois" : "Solde payé"} — ${ins.prenom} ${ins.nom}`,
      texte: double
        ? `${ins.prenom} ${ins.nom} a payé ${fcfa(ins.montantPaye)} pour « ${ins.formation.titre} », soit ${fcfa(ins.montantPaye - prix)} de trop à lui rendre.`
        : `${ins.prenom} ${ins.nom} a payé ${fcfa(montant)} : la formation « ${ins.formation.titre} » est entièrement réglée.`,
      lignes: lignesInscrit(ins, ins.formation.titre), lien: "/dashboard/admin/formations", repondreA: ins.email,
    })] : []),
  ]);
  r.forEach((x) => x.status === "rejected" && console.error("[formations] solde", x.reason));
}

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
  const soldes = await prisma.reglage.findMany({
    where: { cle: { startsWith: PREFIXE_SOLDE }, valeur: { path: ["etat"], equals: "attente" }, updatedAt: { gte: new Date(maintenant - 30 * 86_400_000), lte: new Date(maintenant - 30 * 60_000) } },
    select: { cle: true }, take: 100,
  });
  for (const { cle } of soldes) {
    try { await verifierSolde(cle.slice(PREFIXE_SOLDE.length)); }
    catch (e) { console.error("[formations] rattrapage solde", cle, e); }
  }
  return { enAttente: attente.length, relues, soldesRelus: soldes.length };
}

/**
 * Événement FedaPay reçu par un webhook : met à jour l'inscription liée à la transaction, s'il y en a une.
 * « inconnue » : la transaction ne concerne pas une formation ; « indisponible » : FedaPay doit réessayer.
 */
export async function confirmerParTransaction(id: string): Promise<"inconnue" | "traitee" | "indisponible"> {
  const ins = await prisma.formationInscription.findFirst({ where: { transactionRef: id } });
  if (!ins) {
    const solde = await verifierSolde(id);
    return solde === "inconnue" || solde === "indisponible" ? solde : "traitee";
  }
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
  const reste = await resteDu(ins);
  const envois: Promise<unknown>[] = [
    sendFormationReceipt({
      to: ins.email, prenom: ins.prenom, nom: ins.nom, formation: f.titre,
      dateDebut: fmt.format(f.dateDebut), dateFin: fmt.format(f.dateFin), lieu: f.lieu,
      prixFCFA: ins.montantPaye || f.prixFCFA, reference: ins.reference, methodePaiement: ins.methodePaiement,
      enLigne: session?.enLigne, seances, lien: lienFormation(ins.id), reste,
    }),
  ];
  if (session?.enLigne) envois.push(whatsappInscrit(ins, session));
  if (avecEquipe) {
    envois.push(
      sendFormationInscriptionAdmin({
        prenom: ins.prenom, nom: ins.nom, email: ins.email, telephone: ins.telephone, formation: f.titre,
        reference: ins.reference, structure: ins.structure, secteur: ins.secteur, methodePaiement: ins.methodePaiement,
      }),
      alerterEquipeWhatsApp("Inscription payée", `${ins.prenom} ${ins.nom} — ${f.titre}${reste ? ` (acompte, reste ${fcfa(reste)})` : ""}`, "/dashboard/admin/formations"),
    );
  }
  const r = await Promise.allSettled(envois);
  r.forEach((x) => x.status === "rejected" && console.error("[formations] envoi", x.reason));
}

function whatsappInscrit(ins: InscriptionComplete, session: SessionFormation) {
  const prochaine = session.seances.find((s) => new Date(s.fin).getTime() > Date.now()) ?? session.seances[0];
  return envoyerModele(ins.telephone, "shiftup_formation", [
    ins.prenom, ins.formation.titre, dateSeance(prochaine), lienFormation(ins.id),
  ]);
}

/** Envoie (ou renvoie) à chaque inscrit son lien personnel : la salle s'il a tout payé, sinon le paiement du solde. */
export async function envoyerLienAuxInscrits(slug: string) {
  const session = await lireSession(slug);
  if (!session) return { erreur: "Cette session n'est pas enregistrée." };
  const inscrits = await prisma.formationInscription.findMany({ where: { formation: { slug }, status: "PAIEMENT_CONFIRME" }, include: { formation: true } });
  const restes = await restesDus(inscrits);
  const seances = session.seances.map((s) => ({ date: dateSeance(s), titre: s.titre }));
  let courriels = 0, whatsapp = 0;
  for (const ins of inscrits) {
    const [c, w] = await Promise.allSettled([
      sendFormationLien({ to: ins.email, prenom: ins.prenom, formation: ins.formation.titre, lien: lienFormation(ins.id), reste: restes[ins.id], seances }),
      whatsappInscrit(ins, session),
    ]);
    if (c.status === "fulfilled" && !c.value.error) courriels++;
    if (w.status === "fulfilled" && w.value.ok) whatsapp++;
  }
  return { inscrits: inscrits.length, courriels, whatsapp };
}

/** Supprime définitivement une inscription avec son prix convenu et ses paiements de solde. */
export async function supprimerInscription(id: string): Promise<boolean> {
  const [, , { count }] = await prisma.$transaction([
    prisma.reglage.deleteMany({ where: { cle: clePrix(id) } }),
    prisma.reglage.deleteMany({ where: { cle: { startsWith: PREFIXE_SOLDE }, valeur: { path: ["inscriptionId"], equals: id } } }),
    prisma.formationInscription.deleteMany({ where: { id } }),
  ]);
  return count > 0;
}
