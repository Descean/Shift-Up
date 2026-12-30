/**
 * lib/offres.ts — Offres à prix fixe des prestataires (côté serveur).
 *
 * L'offre est dans ApporteurService (titre, texte, catégorie, prix, délai, validation) ; ses images,
 * sa vidéo, sa fiche et sa part d'affiliation sont dans Reglage (« offre:<id> »), sans changement de base.
 * Une commande est une Prestation ordinaire confiée au prestataire et payée en entier d'avance :
 * customFields.offrePrestataire garde le prix et la part d'affiliation du jour de la commande.
 */
import type { ApporteurService, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { COMPLEMENT_VIDE, type Complement } from "@/lib/offres-regles";

export const cleOffre = (id: string) => `offre:${id}`;
export type Offre = ApporteurService & { complement: Complement; auteur: string };
export type InstantaneOffre = { id: string; affiliation: number };

const avecAuteur = { apporteur: { select: { name: true } } } as const;

async function completer(l: (ApporteurService & { apporteur: { name: string | null } })[]): Promise<Offre[]> {
  const r = l.length ? await prisma.reglage.findMany({ where: { cle: { in: l.map((o) => cleOffre(o.id)) } } }) : [];
  const par = new Map(r.map((x) => [x.cle, x.valeur as unknown as Partial<Complement>]));
  return l.map(({ apporteur, ...o }) => ({ ...o, auteur: apporteur.name ?? "Prestataire", complement: { ...COMPLEMENT_VIDE, ...(par.get(cleOffre(o.id)) ?? {}) } }));
}

/** Prestataires dont le compte est actif : seules leurs offres sont visibles. */
const idsActifs = async () => (await prisma.monteurProfil.findMany({ where: { statut: "ACTIF", type: "INDEPENDANT" }, select: { userId: true } })).map((m) => m.userId);

export async function offresPubliques(categorie?: string): Promise<Offre[]> {
  return completer(await prisma.apporteurService.findMany({
    where: { isApproved: true, isActive: true, apporteurId: { in: await idsActifs() }, ...(categorie ? { category: categorie } : {}) },
    include: avecAuteur, orderBy: { createdAt: "desc" }, take: 200,
  }));
}
export async function offrePublique(id: string): Promise<Offre | null> {
  const o = await prisma.apporteurService.findFirst({ where: { id, isApproved: true, isActive: true, apporteurId: { in: await idsActifs() } }, include: avecAuteur });
  return o ? (await completer([o]))[0] : null;
}
export async function offresDe(where: Prisma.ApporteurServiceWhereInput): Promise<Offre[]> {
  return completer(await prisma.apporteurService.findMany({ where, include: avecAuteur, orderBy: { createdAt: "desc" }, take: 300 }));
}
export const garderComplement = (id: string, c: Complement) => {
  const valeur = c as unknown as Prisma.InputJsonValue;
  return prisma.reglage.upsert({ where: { cle: cleOffre(id) }, update: { valeur }, create: { cle: cleOffre(id), valeur } });
};

/** Offre à l'origine d'une prestation (null pour une demande ordinaire). */
export function offreDe(customFields: unknown): InstantaneOffre | null {
  const o = ((customFields ?? {}) as Record<string, unknown>).offrePrestataire as Partial<InstantaneOffre> | undefined;
  return o?.id ? { id: o.id, affiliation: Number(o.affiliation) || 0 } : null;
}
