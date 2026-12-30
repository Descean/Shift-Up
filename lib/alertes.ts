/**
 * lib/alertes.ts — Alerte de l'équipe par tous les canaux : courriel, cloche de l'espace et WhatsApp.
 *
 * N'échoue jamais : un canal en panne est journalisé et n'empêche ni les autres, ni l'action en cours.
 */
import prisma from "@/lib/prisma";
import { sendAlerteAdmin } from "@/lib/email";
import { creerAvis, type TypeAvis } from "@/lib/notifications";
import { ROLES_DIRECTION } from "@/lib/roles";
import { alerterEquipeWhatsApp } from "@/lib/whatsapp";

export type Alerte = {
  type: TypeAvis;
  titre: string;
  /** Une phrase : ce qui s'est passé et ce qu'il faut faire. */
  texte: string;
  /** Détails affichés dans le courriel (libellé, valeur). */
  lignes?: [string, string][];
  /** Page de l'espace d'administration à ouvrir. */
  lien: string;
  /** Adresse du client : répondre au courriel lui écrit directement. */
  repondreA?: string;
};

async function cloche(a: Alerte) {
  const direction = await prisma.user.findMany({ where: { role: { in: [...ROLES_DIRECTION] } }, select: { id: true } });
  await Promise.all(direction.map((u) => creerAvis({ userId: u.id, type: a.type, titre: a.titre, texte: a.texte, lien: a.lien })));
}

async function courriel(a: Alerte) {
  const r = await sendAlerteAdmin(a);
  if (r.error) throw new Error(r.error.message);
}

export async function alerterEquipe(a: Alerte) {
  const r = await Promise.allSettled([courriel(a), cloche(a), alerterEquipeWhatsApp(a.titre, a.texte, a.lien)]);
  r.forEach((x, i) => x.status === "rejected" && console.error(`[alerte ${["courriel", "cloche", "whatsapp"][i]}] ${a.titre}`, x.reason));
}
