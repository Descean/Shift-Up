/**
 * GET    /api/equipe/offres — Offres du prestataire connecté (Direction : toutes)
 * POST   /api/equipe/offres — Crée une offre, soumise à la Direction avant publication
 * PATCH  /api/equipe/offres { id, … } — Modifie. Prix, délai, affiliation et retrait s'appliquent aussitôt ;
 *        un changement de texte, d'images ou de catégorie repasse devant la Direction.
 *        { id, valider: true|false } — réservé à la Direction
 * DELETE /api/equipe/offres?id= — Supprime l'offre (les commandes déjà passées restent)
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { exigerEquipe } from "@/lib/dossier-serveur";
import { fichierDe } from "@/lib/montage-serveur";
import { lireTarifs } from "@/lib/reglages";
import { isSafe } from "@/lib/validation";
import { alerterEquipeWhatsApp } from "@/lib/whatsapp";
import { sendAlerteDirection } from "@/lib/email";
import { cleOffre, garderComplement, offresDe } from "@/lib/offres";
import { AFFILIATION_MAX, CATEGORIES, IMAGES_MAX, type Complement } from "@/lib/offres-regles";

const txt = (min: number, max: number, m: string) => z.string().trim().min(min, m).max(max).refine(isSafe, "Contenu non autorisé.");
const media = z.object({ url: z.string().url().max(500), nom: z.string().trim().max(200) });
const nb = (max: number) => z.number().positive().max(max).nullable().optional();
const schema = z.object({
  titre: txt(4, 100, "Donnez un titre à votre offre."),
  description: txt(30, 3000, "Décrivez votre offre en quelques phrases (30 caractères au moins)."),
  categorie: z.enum(CATEGORIES.map((c) => c.id) as [string, ...string[]]),
  prix: z.number().int().min(1_000, "Prix minimum : 1 000 F.").max(50_000_000),
  delai: txt(2, 50, "Indiquez le délai de livraison."),
  compris: txt(5, 800, "Dites ce que le prix comprend."),
  affiliation: z.number().min(0).max(AFFILIATION_MAX),
  medias: z.array(media).max(IMAGES_MAX),
  video: media.nullable(),
  fiche: z.object({ surface: nb(100_000), niveaux: z.string().trim().max(20).refine(isSafe).nullable().optional(), chambres: nb(100), largeur: nb(1_000), longueur: nb(1_000) }),
  auteur: z.literal(true, { errorMap: () => ({ message: "Confirmez que ce travail est le vôtre." }) }),
});
const refus = (e: string, status: number) => NextResponse.json({ error: e }, { status });

export async function GET() {
  const a = await exigerEquipe();
  if ("erreur" in a) return a.erreur;
  const offres = await offresDe(a.ctx.direction ? {} : { apporteurId: a.session.user.id });
  return NextResponse.json({ direction: a.ctx.direction, independant: a.ctx.independant, actif: a.ctx.actif, commission: (await lireTarifs()).commissionMonteurs, offres });
}

async function verifier(corps: unknown, moi: string) {
  const p = schema.safeParse(corps);
  if (!p.success) return { erreur: refus(p.error.issues[0]?.message ?? "Vérifiez le formulaire.", 422) };
  const d = p.data;
  if ([...d.medias, ...(d.video ? [d.video] : [])].some((m) => !fichierDe(m.url, moi))) return { erreur: refus("Fichier non reconnu : déposez-le à nouveau.", 422) };
  if (d.categorie === "architecture" && !d.medias.length) return { erreur: refus("Ajoutez au moins une vue du plan.", 422) };
  const { commissionMonteurs } = await lireTarifs();
  if (commissionMonteurs + d.affiliation >= 0.9) return { erreur: refus("Part d'affiliation trop élevée.", 422) };
  const complement: Complement = { medias: d.medias, video: d.video, fiche: d.categorie === "architecture" ? d.fiche : {}, compris: d.compris, affiliation: d.affiliation };
  return { d, complement, base: { title: d.titre, description: d.description, category: d.categorie, priceMin: d.prix, duration: d.delai, commissionRate: commissionMonteurs } };
}

const prevenir = (nom: string, titre: string) => Promise.allSettled([
  sendAlerteDirection({ titre: "Offre d'un prestataire à valider", lignes: [["Prestataire", nom], ["Offre", titre], ["Où", "Espace équipe, rubrique Offres"]] }),
  alerterEquipeWhatsApp("Offre à valider", `${nom} — ${titre}`),
]);

export async function POST(req: NextRequest) {
  const a = await exigerEquipe();
  if ("erreur" in a) return a.erreur;
  if (!a.ctx.independant || !a.ctx.actif) return refus("Seul un prestataire indépendant au compte actif publie des offres.", 403);
  const moi = a.session.user.id;
  if ((await prisma.apporteurService.count({ where: { apporteurId: moi } })) >= 60) return refus("60 offres au plus par prestataire.", 409);
  const v = await verifier(await req.json().catch(() => null), moi);
  if ("erreur" in v) return v.erreur;
  const o = await prisma.apporteurService.create({ data: { ...v.base, apporteurId: moi, isApproved: false } });
  await garderComplement(o.id, v.complement);
  await prevenir(a.session.user.name ?? "Prestataire", o.title);
  return NextResponse.json({ id: o.id }, { status: 201 });
}

const rapide = z.object({
  prix: schema.shape.prix.optional(), delai: schema.shape.delai.optional(), affiliation: schema.shape.affiliation.optional(), enLigne: z.boolean().optional(),
}).strict();

export async function PATCH(req: NextRequest) {
  const a = await exigerEquipe();
  if ("erreur" in a) return a.erreur;
  const { id, ...corps } = ((await req.json().catch(() => null)) ?? {}) as { id?: string; valider?: boolean };
  const [o] = id ? await offresDe({ id, ...(a.ctx.direction ? {} : { apporteurId: a.session.user.id }) }) : [];
  if (!o) return refus("Offre introuvable.", 404);

  if (typeof corps.valider === "boolean") {
    if (!a.ctx.direction) return refus("Réservé à la Direction.", 403);
    await prisma.apporteurService.update({ where: { id: o.id }, data: { isApproved: corps.valider } });
    await prisma.message.create({ data: { senderId: a.session.user.id, recipientId: o.apporteurId, subject: corps.valider ? "Votre offre est en ligne" : "Votre offre a été retirée", content: corps.valider ? `« ${o.title} » est publiée dans le catalogue.` : `« ${o.title} » n'est pas publiée. Écrivez-nous pour savoir quoi corriger.` } }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  if (o.apporteurId !== a.session.user.id) return refus("Seul l'auteur modifie son offre.", 403);
  if (!a.ctx.actif) return refus("Votre compte n'est pas actif.", 403);

  const r = rapide.safeParse(corps);
  if (r.success) {
    const d = r.data;
    await prisma.apporteurService.update({ where: { id: o.id }, data: { ...(d.prix ? { priceMin: d.prix } : {}), ...(d.delai ? { duration: d.delai } : {}), ...(d.enLigne !== undefined ? { isActive: d.enLigne } : {}) } });
    if (d.affiliation !== undefined) await garderComplement(o.id, { ...o.complement, affiliation: d.affiliation });
    return NextResponse.json({ ok: true });
  }
  const v = await verifier(corps, a.session.user.id);
  if ("erreur" in v) return v.erreur;
  await prisma.apporteurService.update({ where: { id: o.id }, data: { ...v.base, isApproved: false } });
  await garderComplement(o.id, v.complement);
  await prevenir(a.session.user.name ?? "Prestataire", v.base.title);
  return NextResponse.json({ ok: true, aValider: true });
}

export async function DELETE(req: NextRequest) {
  const a = await exigerEquipe();
  if ("erreur" in a) return a.erreur;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const { count } = await prisma.apporteurService.deleteMany({ where: { id, orders: { none: {} }, ...(a.ctx.direction ? {} : { apporteurId: a.session.user.id }) } });
  if (!count) return refus("Offre introuvable, ou liée à d'anciennes commandes : retirez-la plutôt du catalogue.", 409);
  await prisma.reglage.deleteMany({ where: { cle: cleOffre(id) } });
  return NextResponse.json({ ok: true });
}
