/**
 * lib/whatsapp-assistant.ts — Assistant WhatsApp de SHIFT UP
 *
 * Reçoit les messages transmis par Meta (voir /api/whatsapp/webhook) et répond :
 *   MENU       liste des choix
 *   DOSSIERS   état des demandes du client (devis, pièces, date limite, dépôt, résultat)
 *   PIÈCES     pièces encore attendues, avec le lien de dépôt
 *   AVIS       avis signalés par la veille (abonnés) ou derniers avis ouverts ; « avis forage » pour chercher.
 *              Le client choisit un avis, lit son résumé (lib/avis-lecture.ts), puis : voir l'avis (PDF),
 *              demander le dossier (courriel déjà écrit, ou retrait par coursier) ou nous confier le montage.
 *   DEVIS      demander un montage de dossier
 *   VEILLE     s'abonner à la veille
 *   ÉQUIPE     passer la main à un membre de l'équipe (l'assistant se tait 24 h)
 *   STOP       ne plus recevoir de messages WhatsApp
 * Autre question : réponse rédigée par l'IA si une clé est configurée (lib/ia.ts), sinon le menu.
 * Le client est reconnu par son numéro (préférence WhatsApp, téléphone du compte ou d'une demande).
 */
import type { AvisMarche, ConversationWhatsApp, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { envoyerBoutons, envoyerDocument, envoyerLien, envoyerListe, envoyerTexte, marquerLu, alerterEquipeWhatsApp } from "@/lib/whatsapp";
import { lienWhatsApp, numeroInternational } from "@/lib/whatsapp-lien";
import { avisOuverts, detailsAvis, lectureConnue, lienPdf, lireAvis, mediaAvis, nomPdf, type Lecture } from "@/lib/avis-lecture";
import { accesDossier, lienDemande, lienMonter, lireCoursier, retraitDossier } from "@/lib/avis-demande";
import { iaDisponible, repondreIA } from "@/lib/ia";
import { bilanPieces, dateLimiteFr, echeance, enAttenteClient, lireMontage, RESULTATS } from "@/lib/montage";
import { sendSuiviAdmin } from "@/lib/email";

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.shiftup.bj").replace(/\/$/, "");
const HEURES_EQUIPE = 24;
const STATUTS: Record<string, string> = {
  EN_ATTENTE: "demande reçue, devis en préparation", DEVIS_ENVOYE: "devis à consulter", EN_ATTENTE_PAIEMENT: "acompte à régler",
  EN_COURS: "en cours", LIVRAISON: "livrables prêts", REVISION: "en révision", TERMINEE: "terminée", ANNULEE: "annulée",
};

export type MessageEntrant = { numero: string; nom?: string | null; waId: string; texte: string; boutonId?: string | null };

// ─── Envoi + journal ─────────────────────────────────────────────────────────

async function journaliser(conversationId: string, auteur: "ASSISTANT" | "EQUIPE", texte: string, waId?: string, statut?: string) {
  await prisma.messageWhatsApp.create({ data: { conversationId, sens: "ENVOYE", auteur, texte, waId: waId ?? null, statut: statut ?? null } });
  await prisma.conversationWhatsApp.update({ where: { id: conversationId }, data: { dernierMessageLe: new Date() } });
}

async function texte(conv: { id: string; numero: string }, t: string) {
  const r = await envoyerTexte(conv.numero, t);
  await journaliser(conv.id, "ASSISTANT", t, r.id, r.ok ? "sent" : "failed");
}

async function boutons(conv: { id: string; numero: string }, t: string, b: { id: string; titre: string }[]) {
  const r = await envoyerBoutons(conv.numero, t, b);
  if (!r.ok) return texte(conv, `${t}\n\n(Les boutons ne s'affichent pas. Écrivez MENU pour continuer, ou ÉQUIPE pour nous parler.)`);
  await journaliser(conv.id, "ASSISTANT", `${t}\n[${b.map((x) => x.titre).join(" | ")}]`, r.id, "sent");
}

async function lien(conv: { id: string; numero: string }, t: string, titre: string, url: string) {
  const r = await envoyerLien(conv.numero, t, titre, url);
  if (!r.ok) return texte(conv, `${t}\n\n${titre} : ${url}`);
  await journaliser(conv.id, "ASSISTANT", `${t}\n[${titre} : ${url}]`, r.id, "sent");
}

/** Ce que l'assistant garde d'un message à l'autre : la dernière liste d'avis envoyée et l'avis ouvert. */
type Etat = { liste?: string[]; recherche?: string | null; page?: number; avisId?: string };
const etatDe = (c: { etat: unknown }) => (c.etat && typeof c.etat === "object" ? (c.etat as Etat) : {});
async function noterEtat(conv: ConversationWhatsApp, e: Etat) {
  conv.etat = { ...etatDe(conv), ...e } as Prisma.JsonObject;
  await prisma.conversationWhatsApp.update({ where: { id: conv.id }, data: { etat: conv.etat as Prisma.InputJsonValue } });
}

async function menu(conv: ConversationWhatsApp, intro: string) {
  if (etatDe(conv).liste?.length) await noterEtat(conv, { liste: [] }); // les chiffres redeviennent ceux du menu
  const lignes = [
    { id: "DOSSIERS", titre: "Mes dossiers", description: "Devis, pièces, date limite, dépôt, résultat" },
    { id: "PIECES", titre: "Pièces à fournir", description: "Ce qui manque encore à vos dossiers" },
    { id: "AVIS", titre: "Avis d'appels d'offres", description: "Les avis qui vous correspondent" },
    { id: "DEVIS", titre: "Monter un dossier", description: "Confier un appel d'offres à SHIFT UP" },
    { id: "VEILLE", titre: "Veille des marchés", description: "Recevoir les avis chaque matin" },
    { id: "EQUIPE", titre: "Parler à l'équipe", description: "Un conseiller vous répond" },
  ];
  const r = await envoyerListe(conv.numero, intro, "Voir le menu", lignes);
  await journaliser(conv.id, "ASSISTANT", `${intro}\n[menu : ${lignes.map((l) => l.titre).join(", ")}]`, r.id, r.ok ? "sent" : "failed");
}

// ─── Reconnaissance du client ────────────────────────────────────────────────

async function trouverClient(numeroWa: string) {
  // Les anciens numéros béninois à 8 chiffres sont comparés aussi sous leur forme actuelle (préfixe 01)
  const numero = numeroInternational(numeroWa) ?? numeroWa;
  const plus = `+${numero}`;
  const pref = await prisma.preferenceNotification.findFirst({ where: { numero: plus }, select: { userId: true } }).catch(() => null);
  if (pref) return pref.userId;
  const huit = numero.slice(-8);
  const local = numero.startsWith("229") ? numero.slice(3) : numero;
  const u = await prisma.user.findFirst({
    where: { OR: [{ phone: { in: [numero, plus, local, `+229 ${local}`] } }, { phone: { endsWith: huit } }] },
    select: { id: true }, orderBy: { createdAt: "asc" },
  });
  if (u) return u.id;
  const p = await prisma.prestation.findFirst({ where: { OR: [{ phone: { in: [numero, plus, local] } }, { phone: { endsWith: huit } }] }, select: { clientId: true }, orderBy: { createdAt: "desc" } });
  return p?.clientId ?? null;
}

// ─── Réponses ────────────────────────────────────────────────────────────────

async function resumeDossiers(userId: string) {
  const ps = await prisma.prestation.findMany({
    where: { clientId: userId, status: { notIn: ["ANNULEE"] } }, orderBy: { createdAt: "desc" }, take: 8,
    include: { service: { select: { title: true } } },
  });
  const actives = ps.filter((p) => p.status !== "TERMINEE" || lireMontage(p.customFields).resultat?.statut === "EN_ATTENTE").slice(0, 5);
  if (!actives.length) return null;
  return actives.map((p) => {
    const m = lireMontage(p.customFields);
    const nom = m.dossier ? `${m.dossier.referenceAvis} — ${m.dossier.intitule.slice(0, 60)}` : (p.service?.title ?? p.customService ?? p.sector ?? "Prestation");
    const infos = [STATUTS[p.status] ?? p.status];
    if (m.dossier && !m.depot) infos.push(`dépôt ${echeance(m.dossier.dateLimite).libelle.toLowerCase()} (${dateLimiteFr(m.dossier.dateLimite)})`);
    const att = m.pieces.length ? bilanPieces(m.pieces).attendues : 0;
    if (att && !m.depot) infos.push(`${att} pièce(s) à fournir`);
    if (m.depot) infos.push("offre déposée");
    if (m.resultat && m.resultat.statut !== "EN_ATTENTE") infos.push(RESULTATS[m.resultat.statut].toLowerCase());
    if (p.amount > 0 && p.amountPaid < p.amount - 1 && ["EN_COURS", "LIVRAISON", "REVISION"].includes(p.status)) infos.push(`reste à payer ${Math.round(p.amount - p.amountPaid).toLocaleString("fr-FR")} F`);
    return `• *${nom}*\n  ${infos.join(" · ")}`;
  }).join("\n\n");
}

async function piecesManquantes(userId: string) {
  const ps = await prisma.prestation.findMany({ where: { clientId: userId, status: { notIn: ["ANNULEE", "TERMINEE"] } }, orderBy: { createdAt: "desc" }, take: 10 });
  const blocs = ps.flatMap((p) => {
    const m = lireMontage(p.customFields);
    const att = m.pieces.filter(enAttenteClient);
    if (!att.length || m.depot) return [];
    return [`*${m.dossier?.referenceAvis ?? "Dossier"}*${m.dossier ? ` (date limite ${dateLimiteFr(m.dossier.dateLimite)})` : ""}\n${att.slice(0, 15).map((x) => `- ${x.libelle}${x.statut === "A_REPRENDRE" && x.commentaireAdmin ? ` _(à reprendre : ${x.commentaireAdmin})_` : ""}`).join("\n")}${att.length > 15 ? `\n… et ${att.length - 15} autre(s)` : ""}`];
  });
  return blocs.length ? blocs.join("\n\n") : null;
}

const PETITS_MOTS = new Set(["les", "des", "aux", "une", "sur", "pour", "dans", "avec", "par", "avis", "appel", "appels", "offre", "offres", "marche", "marches", "public", "publics"]);
const PAR_PAGE = 8;
const dateCourte = (d: Date) => d.toLocaleString("fr-FR", { timeZone: "Africa/Porto-Novo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(/,? (\d{2}):(\d{2})$/, " à $1 h $2").replace(" h 00", " h");
const couper = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : t);

type ListeAvis = { titre: string; liste: AvisMarche[]; abonne?: boolean };
async function avisPour(userId: string | null, recherche: string | null): Promise<ListeAvis> {
  if (recherche) {
    // Comparaison sans accents ni pluriel : « rehabilitation », « climatiseurs »… ; les petits mots sont ignorés
    const mots = normal(recherche).split(/[^a-z0-9]+/).filter((m) => m.length >= 3 && !PETITS_MOTS.has(m)).map((m) => (m.length > 4 ? m.replace(/(aux|s|x)$/, "") : m)).slice(0, 4);
    if (!mots.length) return avisPour(userId, null);
    const tous = await prisma.avisMarche.findMany({ where: avisOuverts(), orderBy: { dateLimite: "asc" }, take: 500 });
    const r = tous.filter((a) => { const t = normal(`${a.objet} ${a.autorite ?? ""} ${a.reference} ${a.lieu ?? ""}`); return mots.every((m) => t.includes(m)); });
    return { titre: `Avis ouverts pour « ${recherche} »`, liste: r };
  }
  const ab = userId ? await prisma.abonnementVeille.findUnique({ where: { userId } }) : null;
  if (ab && ab.statut === "ACTIF") {
    const al = await prisma.alerteVeille.findMany({ where: { abonnementId: ab.id, avis: avisOuverts() }, include: { avis: true }, orderBy: { createdAt: "desc" }, take: 80 });
    if (al.length) return { titre: "Les derniers avis de votre veille", liste: al.map((x) => x.avis), abonne: true };
  }
  const r = await prisma.avisMarche.findMany({ where: avisOuverts(), orderBy: { createdAt: "desc" }, take: 80 });
  return { titre: "Derniers avis publiés", liste: r, abonne: false };
}

/** Liste numérotée ; le client ouvre un avis avec le bouton ou en répondant par son numéro. */
async function listerAvis(conv: ConversationWhatsApp, recherche: string | null, page = 0) {
  const r = await avisPour(conv.userId, recherche);
  const veille = `${APP_URL}/dashboard/client/veille`;
  if (!r.liste.length) {
    await noterEtat(conv, { liste: [] });
    await texte(conv, `${r.titre} :\n\nAucun avis ouvert ne correspond pour le moment.\n\nPour être prévenu dès qu'il en paraît un : ${veille}`);
    return;
  }
  const debut = page * PAR_PAGE < r.liste.length ? page * PAR_PAGE : 0;
  const vus = r.liste.slice(debut, debut + PAR_PAGE);
  const reste = r.liste.length - debut - vus.length;
  await noterEtat(conv, { liste: r.liste.slice(0, debut + vus.length).map((a) => a.id), recherche, page: debut / PAR_PAGE });
  const corps = vus.map((a, i) => `*${debut + i + 1}.* ${couper(a.objet, 130)}\n${[a.autorite ? couper(a.autorite, 60) : null, a.dateLimite ? `avant le ${dateCourte(a.dateLimite)}` : null].filter(Boolean).join(", ")}`).join("\n\n");
  const astuce = recherche || page ? "" : "\nPour chercher : écrivez « avis » et votre activité (ex. avis forage).";
  const lignes = vus.map((a, i) => ({ id: `AVIS:${a.id}`, titre: couper(`${debut + i + 1}. ${detailsAvis(a).sigle || a.autorite || a.reference}`, 24), description: couper(a.objet, 72) }));
  if (reste > 0) lignes.push({ id: `SUITE:${debut / PAR_PAGE + 1}`, titre: "Voir la suite", description: `${reste} autre(s) avis` });
  // Les avis partent en texte simple : ils arrivent toujours. Le bouton suit dans un second message ;
  // s'il est refusé, le client répond par le numéro de l'avis.
  await texte(conv, `${r.titre} :\n\n${corps}\n\nPour ouvrir un avis, répondez par son numéro.${astuce}`);
  const invite = "Ou choisissez l'avis ici :";
  const e = await envoyerListe(conv.numero, invite, "Ouvrir un avis", lignes);
  if (e.ok) await journaliser(conv.id, "ASSISTANT", invite, e.id, "sent");
  else if (reste > 0) await texte(conv, `Il reste ${reste} autre(s) avis : écrivez SUITE pour les voir.`);
}

/** Résumé d'un avis : les données du portail, complétées par la lecture du PDF officiel. */
function resumeAvis(a: AvisMarche, l: Lecture | null) {
  const jours = a.dateLimite ? Math.floor((a.dateLimite.getTime() - Date.now()) / 86_400_000) : null;
  const lots = l?.lots.filter((x) => x.objet) ?? [];
  const nb = Number(detailsAvis(a).nombreLots) || 0;
  return [
    `*${couper(a.objet, 300)}*`,
    [a.autorite, `Réf. ${a.reference}`, a.dateLimite ? `Dépôt avant le ${dateCourte(a.dateLimite)}${jours !== null && jours >= 1 ? ` (dans ${jours} jour${jours > 1 ? "s" : ""})` : ""}` : null].filter(Boolean).join("\n"),
    l?.resume ?? null,
    lots.length > 1 ? `*Lots*\n${lots.slice(0, 8).map((x) => `${x.numero}. ${x.objet}${x.garantie ? ` (garantie : ${x.garantie})` : ""}`).join("\n")}${lots.length > 8 ? `\n… et ${lots.length - 8} autre(s)` : ""}` : !l && nb > 1 ? `${nb} lots` : null,
    l?.delai ? `*Durée* : ${l.delai}` : null,
    l?.garantie ? `*Garantie de soumission* : ${l.garantie}` : lots.length === 1 && lots[0].garantie ? `*Garantie de soumission* : ${lots[0].garantie}` : null,
    l?.conditions.length ? `*Il faut notamment*\n${l.conditions.map((c) => `- ${c}`).join("\n")}` : null,
    l ? "_Résumé automatique : en cas de doute, l'avis officiel fait foi._" : null,
  ].filter(Boolean).join("\n\n");
}

const trouverAvis = (id: string) => prisma.avisMarche.findUnique({ where: { id } });

/** Lecture de l'avis ; prévient le client quand elle n'est pas encore prête. */
async function lectureAvec(conv: ConversationWhatsApp, a: AvisMarche) {
  const l = await lectureConnue(a);
  if (l !== undefined) return l;
  if (a.dateLimite && a.dateLimite < new Date()) return null; // avis clos : plus de lecture
  await texte(conv, "Je lis l'avis officiel pour vous. Un instant…");
  return lireAvis(a);
}

async function ouvrirAvis(conv: ConversationWhatsApp, a: AvisMarche) {
  await noterEtat(conv, { avisId: a.id });
  const t = resumeAvis(a, await lectureAvec(conv, a));
  const b = [{ id: `VOIR:${a.id}`, titre: "Voir l'avis" }, { id: `DOSSIER:${a.id}`, titre: "Demander le dossier" }, { id: `MONTER:${a.id}`, titre: "Monter le dossier" }];
  // Un message à boutons est limité à 1 024 caractères : au-delà, le résumé part seul
  if (t.length <= 1000) await boutons(conv, t, b);
  else { await texte(conv, t); await boutons(conv, "Que voulez-vous faire avec cet avis ?", b); }
}

async function voirAvis(conv: ConversationWhatsApp, a: AvisMarche) {
  const media = await mediaAvis(a);
  const e = media ? await envoyerDocument(conv.numero, media, nomPdf(a), `Avis ${a.reference}`) : null;
  if (e) await journaliser(conv.id, "ASSISTANT", `[PDF : ${nomPdf(a)}]`, e.id, e.ok ? "sent" : "failed");
  if (!e?.ok) {
    const url = (await lienPdf(a)) ?? a.lien;
    if (url) await lien(conv, `L'avis ${a.reference} se lit sur le site officiel.`, "Ouvrir l'avis", url);
    else await texte(conv, "Le texte de cet avis n'est pas en ligne. Écrivez ÉQUIPE et nous vous aidons à l'obtenir.");
  }
  await boutons(conv, "Après votre lecture :", [{ id: `DOSSIER:${a.id}`, titre: "Demander le dossier" }, { id: `MONTER:${a.id}`, titre: "Monter le dossier" }, { id: `SUITE:${etatDe(conv).page ?? 0}`, titre: "Autres avis" }]);
}

async function demanderDossier(conv: ConversationWhatsApp, a: AvisMarche) {
  const l = await lectureAvec(conv, a);
  const acces = accesDossier(a, l);
  const retrait = retraitDossier(a, l).join("\n");
  const recu = { id: `RECU:${a.id}`, titre: "J'ai le dossier" };
  if (acces.mode === "EN_LIGNE") {
    await lien(conv, "Pour cet avis, le dossier se trouve en ligne, sur le site de l'organisme. Une inscription gratuite peut être demandée.", "Ouvrir le site", acces.url);
    await boutons(conv, "Une fois le dossier téléchargé :", [recu, { id: `MONTER:${a.id}`, titre: "Monter le dossier" }]);
    return;
  }
  if (acces.mode === "COURRIEL") {
    await lien(conv, `${acces.sur ? "Ce dossier peut se demander par courriel." : "L'avis donne une adresse de courriel, sans préciser si le dossier s'envoie par ce moyen. Vous pouvez essayer."}\n\nVotre demande est déjà écrite : relisez-la, puis envoyez-la depuis votre boîte.`, "Écrire le courriel", lienDemande(a.id, conv.id));
    await boutons(conv, `Vous pouvez aussi le retirer sur place :\n${retrait}`, [recu, { id: `RETRAIT:${a.id}`, titre: "Le faire retirer" }, { id: `MONTER:${a.id}`, titre: "Monter le dossier" }]);
    return;
  }
  await boutons(conv, `${!l ? "Le dossier se retire auprès de l'autorité." : l.dossier.parCourriel === "NON" ? "Ce dossier ne s'obtient pas par courriel : il faut le retirer sur place." : "L'avis n'indique pas d'adresse de courriel : le dossier se retire sur place."}\n\n${retrait}\n\nVous ne pouvez pas vous déplacer ? Nous pouvons le retirer pour vous.`, [{ id: `RETRAIT:${a.id}`, titre: "Le faire retirer" }, recu, { id: `MONTER:${a.id}`, titre: "Monter le dossier" }]);
}

async function faireRetirer(conv: ConversationWhatsApp, a: AvisMarche, nom: string) {
  const c = await lireCoursier();
  if (c) {
    await lien(conv, `${c.nom || "Notre coursier"} retire le dossier et vous le fait parvenir. Écrivez-lui : il vous donne le prix de la course avant de partir.`, "Écrire au coursier",
      lienWhatsApp(c.numero, `Bonjour, je voudrais faire retirer un dossier.\nAvis : ${a.reference}\n${couper(a.objet, 200)}\n${retraitDossier(a, await lectureConnue(a) ?? null).join("\n")}`));
    return;
  }
  await passerEquipe(conv, nom, "Retrait de dossier demandé", `${a.reference} — ${couper(a.objet, 200)} — ${a.autorite ?? ""}`,
    "C'est noté. Un membre de l'équipe vous répond ici pour organiser le retrait et vous donner le prix de la course.");
}

/** L'équipe prend la main : l'assistant se tait 24 h, sauf si le client appuie sur un bouton d'avis. */
async function passerEquipe(conv: ConversationWhatsApp, nom: string, titre: string, detail: string, reponse: string) {
  await prisma.conversationWhatsApp.update({ where: { id: conv.id }, data: { humainJusquau: new Date(Date.now() + HEURES_EQUIPE * 3600_000) } });
  await texte(conv, reponse);
  await Promise.allSettled([
    alerterEquipeWhatsApp(titre, `${nom} (+${conv.numero}) — ${detail}`.slice(0, 600), "/dashboard/admin/whatsapp"),
    sendSuiviAdmin({ clientName: nom, clientEmail: "contact@shiftup.bj", serviceName: "Assistant WhatsApp", prestationId: conv.id, titre, lignes: [["Numéro", `+${conv.numero}`], ["Détail", detail.slice(0, 500)]] }),
  ]);
}

/** Boutons du parcours « avis ». Renvoie null si le message n'en fait pas partie. */
async function parcoursAvis(conv: ConversationWhatsApp, action: string, id: string, nom: string) {
  if (action === "SUITE") { await listerAvis(conv, etatDe(conv).recherche ?? null, Math.max(0, Number(id) || 0)); return { action: "avis" }; }
  const a = await trouverAvis(id);
  if (!a) { await texte(conv, "Cet avis n'est plus disponible. Écrivez AVIS pour voir ceux qui sont ouverts."); return { action: "avis-absent" }; }
  if (action === "AVIS") await ouvrirAvis(conv, a);
  else if (action === "VOIR") await voirAvis(conv, a);
  else if (a.dateLimite && a.dateLimite < new Date()) await boutons(conv, `La date limite de l'avis ${a.reference} est passée.`, [{ id: "AVIS", titre: "Voir les avis" }]);
  else if (action === "DOSSIER") await demanderDossier(conv, a);
  else if (action === "RETRAIT") await faireRetirer(conv, a, nom);
  else await lien(conv, action === "RECU"
    ? "Très bien. Déposez le dossier dans votre demande : nous le lisons et nous vous envoyons le devis, avec la liste des pièces à fournir."
    : `Nous montons votre offre pour l'avis ${a.reference}. La fiche est déjà remplie : vérifiez-la et ajoutez votre entreprise. Vous recevez ensuite le devis.`, "Monter le dossier", lienMonter(a.id));
  return { action: action.toLowerCase() };
}

const SYSTEME_IA = `Tu es l'assistant WhatsApp de SHIFT UP, cabinet béninois (Abomey-Calavi) qui monte les dossiers de soumission aux appels d'offres publics et privés au Bénin (marchés publics SIGMaP, bailleurs : Banque mondiale, BAD, AFD, UE, ONG), propose une veille des appels d'offres, des formations au montage de dossiers et de l'assistance comptable, fiscale et administrative.
Règles : réponds en français, simplement, en 6 lignes au plus, sur le ton d'un conseiller courtois. N'invente jamais un avis, une date, un montant, un tarif ni un engagement : si tu ne sais pas, propose d'écrire ÉQUIPE pour parler à un conseiller. Pour demander un montage, indique ${APP_URL}/services/souscrire?service=montage-dossier. Tu peux rappeler les mots MENU, DOSSIERS, PIÈCES, AVIS, ÉQUIPE.`;

// ─── Traitement d'un message reçu ────────────────────────────────────────────

const normal = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

export async function traiterMessage(m: MessageEntrant) {
  const numero = m.numero.replace(/\D/g, ""); // identifiant WhatsApp de l'expéditeur, tel quel
  if (await prisma.messageWhatsApp.findUnique({ where: { waId: m.waId } })) return { doublon: true };

  let conv = await prisma.conversationWhatsApp.findUnique({ where: { numero } });
  const nouveau = !conv;
  if (!conv) conv = await prisma.conversationWhatsApp.create({ data: { numero, nom: m.nom ?? null, userId: await trouverClient(numero) } });
  else if (!conv.userId) conv = await prisma.conversationWhatsApp.update({ where: { id: conv.id }, data: { userId: await trouverClient(numero) } });

  await prisma.messageWhatsApp.create({ data: { conversationId: conv.id, sens: "RECU", auteur: "CLIENT", texte: m.texte.slice(0, 4000) || "(message sans texte)", waId: m.waId } });
  conv = await prisma.conversationWhatsApp.update({
    where: { id: conv.id },
    data: { dernierRecuLe: new Date(), dernierMessageLe: new Date(), nonLus: { increment: 1 }, ...(m.nom && !conv.nom ? { nom: m.nom } : {}) },
  });
  await marquerLu(m.waId);

  const choix = normal(m.boutonId ?? m.texte);
  const prenom = (m.nom ?? "").split(" ")[0];

  // STOP fonctionne toujours, même quand l'équipe a pris la main
  if (/^(stop|arret|desabonner|desinscrire)\b/.test(choix)) {
    if (conv.userId) await prisma.preferenceNotification.updateMany({ where: { userId: conv.userId }, data: { whatsapp: false, consentLe: null } });
    await texte(conv, "C'est noté : vous ne recevrez plus de notifications WhatsApp de SHIFT UP. Vous pouvez nous écrire ici à tout moment.");
    return { action: "stop" };
  }
  // Boutons d'un avis : ils répondent toujours, même quand l'équipe suit la conversation
  const bouton = m.boutonId?.match(/^(AVIS|VOIR|DOSSIER|MONTER|RETRAIT|RECU|SUITE):([\w-]{1,40})$/);
  if (bouton) return parcoursAvis(conv, bouton[1], bouton[2], m.nom ?? numero);
  if (conv.humainJusquau && conv.humainJusquau > new Date()) return { action: "equipe-en-cours" };

  if (choix === "suite" && etatDe(conv).liste?.length) return parcoursAvis(conv, "SUITE", String((etatDe(conv).page ?? 0) + 1), m.nom ?? numero);

  // « 3 » après une liste d'avis : ouvre le troisième
  const rang = choix.match(/^(?:avis\s*)?(?:n[°o]?\s*)?(\d{1,2})$/)?.[1];
  const vise = rang ? etatDe(conv).liste?.[Number(rang) - 1] : undefined;
  if (vise) return parcoursAvis(conv, "AVIS", vise, m.nom ?? numero);

  const userId = conv.userId;
  const sansCompte = `Je ne trouve pas de compte SHIFT UP lié à ce numéro. Indiquez-le dans votre profil (rubrique « Notifications WhatsApp ») sur ${APP_URL}/dashboard/client/profil, ou écrivez ÉQUIPE.`;

  // Premier message : le menu, sauf si la personne a déjà écrit une commande (« avis forage »)
  const commande = /^(dossiers|pieces?|avis|chercher?|recherche|devis|veille|equipe|[1-6]$)/.test(choix);
  if ((nouveau && !commande) || /^(menu|bonjour|bonsoir|salut|hello|hi|start|aide|help|0)$/.test(choix)) {
    await menu(conv, `${prenom ? `Bonjour ${prenom}` : "Bonjour"}, je suis l'assistant de SHIFT UP. Que souhaitez-vous faire ?`);
    return { action: "menu" };
  }

  if (choix === "dossiers" || choix === "1" || /^mes dossiers?/.test(choix)) {
    if (!userId) { await texte(conv, sansCompte); return { action: "sans-compte" }; }
    const r = await resumeDossiers(userId);
    await boutons(conv, r ? `Vos dossiers en cours :\n\n${r}\n\nDétails : ${APP_URL}/dashboard/client/prestations` : "Vous n'avez pas de dossier en cours.", [{ id: "PIECES", titre: "Pièces à fournir" }, { id: "DEVIS", titre: "Monter un dossier" }, { id: "EQUIPE", titre: "Parler à l'équipe" }]);
    return { action: "dossiers" };
  }

  if (choix === "pieces" || choix === "2" || /^pieces?\b/.test(choix)) {
    if (!userId) { await texte(conv, sansCompte); return { action: "sans-compte" }; }
    const r = await piecesManquantes(userId);
    await texte(conv, r ? `Pièces encore attendues :\n\n${r}\n\nDéposez-les ici : ${APP_URL}/dashboard/client/prestations\nVous n'avez pas une pièce ? Écrivez ÉQUIPE.` : "Aucune pièce en attente pour vos dossiers. Merci !");
    return { action: "pieces" };
  }

  const recherche = choix.match(/^(?:avis|chercher|recherche|cherche)\s*[:«"]?\s*(.{3,60}?)[»"]?$/)?.[1] ?? null;
  if (choix === "avis" || choix === "3" || recherche) {
    await listerAvis(conv, recherche ? m.texte.trim().replace(/^[^\s:«"]+[\s:«"]*/, "").replace(/[\s»"]+$/, "") : null);
    return { action: "avis" };
  }

  if (choix === "devis" || choix === "4" || /montage|monter un dossier|soumission|soumissionner/.test(choix)) {
    await boutons(conv, `Pour nous confier un appel d'offres, déposez le DAO et dites-nous ce qu'il faut faire (par écrit ou en message vocal) :\n${APP_URL}/services/souscrire?service=montage-dossier\n\nNous lisons le dossier et vous envoyons le devis, avec la liste des pièces à fournir.`, [{ id: "EQUIPE", titre: "Parler à l'équipe" }, { id: "MENU", titre: "Menu" }]);
    return { action: "devis" };
  }

  if (choix === "veille" || choix === "5") {
    await texte(conv, `La veille SHIFT UP vous envoie chaque matin les avis du Bénin qui correspondent à vos secteurs (portail national, SBEE, Banque mondiale, Nations unies, Enabel, GIZ, BOAD…). Choisissez vos critères ici :\n${APP_URL}/dashboard/client/veille`);
    return { action: "veille" };
  }

  if (choix === "equipe" || choix === "6" || /conseiller|humain|quelqu.un|agent|appel(ez|er)[- ]moi/.test(choix)) {
    await passerEquipe(conv, m.nom ?? numero, "Client à rappeler sur WhatsApp", m.texte, "Un membre de l'équipe SHIFT UP va vous répondre ici dès que possible (du lundi au samedi). Vous pouvez déjà décrire votre besoin.");
    return { action: "equipe" };
  }

  // Question libre
  if (iaDisponible()) {
    const derniers = await prisma.messageWhatsApp.findMany({ where: { conversationId: conv.id }, orderBy: { createdAt: "desc" }, take: 8 });
    const contexte = userId ? await resumeDossiers(userId) : null;
    const historique = derniers.reverse().map((x) => ({ role: x.sens === "RECU" ? ("user" as const) : ("assistant" as const), content: x.texte }));
    const ouvert = etatDe(conv).avisId ? await trouverAvis(etatDe(conv).avisId!) : null;
    const lu = ouvert ? await lectureConnue(ouvert) : null;
    const avisOuvert = ouvert ? `\n\nDernier avis ouvert par ce client (réponds à partir de ces données ; si la réponse n'y est pas, dis-le et propose de lire l'avis) :\n${resumeAvis(ouvert, lu ?? null)}${lu?.depot ? `\nDépôt : ${lu.depot}` : ""}\n${retraitDossier(ouvert, lu ?? null).join("\n")}` : "";
    const systeme = `${SYSTEME_IA}${avisOuvert}${contexte ? `\n\nDossiers de ce client (ne pas inventer au-delà) :\n${contexte}` : "\n\nCe numéro n'est lié à aucun compte client."}`;
    const r = await repondreIA(systeme, fusionner(historique));
    if (r) {
      await boutons(conv, r, [{ id: "MENU", titre: "Menu" }, { id: "EQUIPE", titre: "Parler à l'équipe" }]);
      return { action: "ia" };
    }
  }
  await menu(conv, "Je n'ai pas bien compris. Choisissez une option, ou écrivez ÉQUIPE pour parler à un conseiller.");
  return { action: "incompris" };
}

/** L'API des modèles exige une alternance utilisateur/assistant qui commence par l'utilisateur. */
function fusionner(t: { role: "user" | "assistant"; content: string }[]) {
  const r: typeof t = [];
  for (const x of t) {
    if (r.length && r[r.length - 1].role === x.role) r[r.length - 1].content += `\n${x.content}`;
    else r.push({ ...x });
  }
  while (r.length && r[0].role !== "user") r.shift();
  return r.length ? r : [{ role: "user" as const, content: "Bonjour" }];
}

/** Statuts de remise (sent, delivered, read, failed) transmis par Meta. */
export async function majStatut(waId: string, statut: string) {
  await prisma.messageWhatsApp.updateMany({ where: { waId }, data: { statut } });
}

/** Réponse de l'équipe depuis la boîte de réception (fenêtre de 24 h). */
export async function repondreEquipe(conversationId: string, t: string, heures = HEURES_EQUIPE) {
  const conv = await prisma.conversationWhatsApp.findUniqueOrThrow({ where: { id: conversationId } });
  if (!conv.dernierRecuLe || Date.now() - conv.dernierRecuLe.getTime() > 24 * 3600_000) {
    return { ok: false as const, erreur: "Le client n'a pas écrit depuis plus de 24 h : WhatsApp n'autorise qu'un message modèle. Utilisez le bouton « Écrire sur WhatsApp » de la fiche prestation." };
  }
  const r = await envoyerTexte(conv.numero, t);
  await journaliser(conv.id, "EQUIPE", t, r.id, r.ok ? "sent" : "failed");
  await prisma.conversationWhatsApp.update({ where: { id: conv.id }, data: { humainJusquau: new Date(Date.now() + heures * 3600_000), nonLus: 0 } });
  return r.ok ? { ok: true as const } : { ok: false as const, erreur: `Envoi refusé par WhatsApp : ${r.erreur}` };
}
