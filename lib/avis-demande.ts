/**
 * lib/avis-demande.ts — Demande du dossier d'appel à concurrence.
 * Le client reçoit sur WhatsApp un lien vers /avis/<id>/dossier : son courriel à l'autorité y est déjà écrit.
 * Le lien porte l'identifiant signé de sa conversation, pour reprendre son nom et son numéro.
 */
import crypto from "crypto";
import type { AvisMarche } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { Lecture } from "@/lib/avis-lecture";
import { detailsAvis } from "@/lib/avis-lecture";

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.shiftup.bj").replace(/\/$/, "");
/** Adresse de SHIFT UP mise en copie visible de la demande. */
export const COPIE_DOSSIER = process.env.DOSSIERS_EMAIL ?? "contact@shiftup.bj";

function signature(conv: string, avis: string) {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET manquant.");
  return crypto.createHmac("sha256", secret).update(`demande-dossier:${conv}:${avis}`).digest("base64url").slice(0, 32);
}
export const lienDemande = (avis: string, conv: string) => `${APP_URL}/avis/${avis}/dossier?c=${conv}.${signature(conv, avis)}`;
export const lienMonter = (avis: string) => `${APP_URL}/dashboard/client/nouvelle-demande?avis=${avis}`;

/** Identifiant de la conversation si le lien est authentique, sinon null. */
export function lireLienDemande(c: unknown, avis: string): string | null {
  if (typeof c !== "string" || c.length > 120) return null;
  const [conv, recu, ...reste] = c.split(".");
  if (!conv || !recu || reste.length) return null;
  const a = Buffer.from(recu), b = Buffer.from(signature(conv, avis));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? conv : null;
}

/** Portails où le dossier se télécharge directement, sans demande à l'autorité. */
const EN_LIGNE = new Set(["ENABEL", "UNGM", "PNUD", "UNFPA", "BANQUE_MONDIALE", "GIZ", "BOAD"]);
export type Acces = { mode: "EN_LIGNE"; url: string } | { mode: "COURRIEL"; courriel: string; sur: boolean } | { mode: "SUR_PLACE" };

export function accesDossier(a: AvisMarche, l: Lecture | null): Acces {
  if (EN_LIGNE.has(a.source) && a.lien) return { mode: "EN_LIGNE", url: a.lien };
  if (l?.dossier.courriel && l.dossier.parCourriel !== "NON") return { mode: "COURRIEL", courriel: l.dossier.courriel, sur: l.dossier.parCourriel === "OUI" };
  return { mode: "SUR_PLACE" };
}

/** Où, quand et à quel prix retirer le dossier (lignes prêtes à afficher). */
export function retraitDossier(a: AvisMarche, l: Lecture | null): string[] {
  const lieu = l?.dossier.lieu ?? detailsAvis(a).lieuAcquisitionDao?.trim() ?? null;
  return [lieu ? `Où : ${lieu}` : a.autorite ? `Où : ${a.autorite}` : null, l?.dossier.horaires ? `Quand : ${l.dossier.horaires}` : null, l?.dossier.prix ? `Prix du dossier : ${l.dossier.prix}` : null].filter((x): x is string => Boolean(x));
}

/** Coursier qui retire les dossiers pour les clients (réglé dans l'administration WhatsApp). */
export type Coursier = { nom: string; numero: string };
export async function lireCoursier(): Promise<Coursier | null> {
  const v = (await prisma.reglage.findUnique({ where: { cle: "coursier" } }).catch(() => null))?.valeur as Partial<Coursier> | undefined;
  return v?.numero ? { nom: v.nom ?? "", numero: v.numero } : null;
}
export async function enregistrerCoursier(c: Coursier) {
  await prisma.reglage.upsert({ where: { cle: "coursier" }, update: { valeur: c }, create: { cle: "coursier", valeur: c } });
}
