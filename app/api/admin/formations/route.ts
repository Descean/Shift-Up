import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { cleSession, schemaSession } from "@/lib/formations";
import { envoyerLienAuxInscrits, lireSession, restesDus } from "@/lib/formations-serveur";
import { lienFormation } from "@/lib/formations-acces";
import { salleConfiguree } from "@/lib/salle-video";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role || !["ADMIN", "DEVELOPER"].includes(session.user.role)) {
    return null;
  }
  return session;
}

export async function GET(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const formationSlug = searchParams.get("slug") ?? undefined;
  const status = searchParams.get("status") ?? undefined;
  const search = searchParams.get("search") ?? undefined;

  const where: Record<string, unknown> = {};
  if (formationSlug) where.formation = { slug: formationSlug };
  if (status) where.status = status;
  if (search) {
    where.OR = [
      { prenom: { contains: search, mode: "insensitive" } },
      { nom: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { structure: { contains: search, mode: "insensitive" } },
      { reference: { contains: search, mode: "insensitive" } },
    ];
  }

  const [inscriptions, total, formations] = await Promise.all([
    prisma.formationInscription.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { formation: { select: { titre: true, slug: true, prixFCFA: true } } },
    }),
    prisma.formationInscription.count({ where }),
    prisma.formation.findMany({
      orderBy: { dateDebut: "desc" },
      include: { inscriptions: { where: { status: "PAIEMENT_CONFIRME" }, select: { id: true, status: true, typeInscription: true, montantPaye: true } } },
    }),
  ]);

  const [restes, sessions] = await Promise.all([
    restesDus(inscriptions),
    Promise.all(formations.map(async ({ inscriptions: payes, ...f }) => {
      const dus = Object.values(await restesDus(payes.map((i) => ({ ...i, formation: f })))).filter((n) => n > 0);
      return { ...f, inscrits: payes.length, doivent: dus.length, resteTotal: dus.reduce((a, n) => a + n, 0), session: await lireSession(f.slug) };
    })),
  ]);
  const comptes = new Map((await prisma.formationInscription.groupBy({ by: ["formationId"], _count: true })).map((c) => [c.formationId, c._count]));
  return NextResponse.json({
    inscriptions: inscriptions.map((i) => ({ ...i, reste: restes[i.id], lien: i.status === "PAIEMENT_CONFIRME" ? lienFormation(i.id) : null })),
    total, formations: sessions.map((f) => ({ ...f, dossiers: comptes.get(f.id) ?? 0 })), salle: salleConfiguree(),
  });
}

const schemaFormation = z.object({
  action: z.literal("enregistrer"),
  slug: z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Adresse : minuscules, chiffres et tirets uniquement").max(80),
  titre: z.string().trim().min(3).max(160),
  description: z.string().trim().max(400).default(""),
  lieu: z.string().trim().min(2).max(120),
  prixFCFA: z.number().int().min(100).max(5_000_000),
  placesMax: z.number().int().min(1).max(5000),
  isActive: z.boolean().default(true),
  session: schemaSession,
}).superRefine((f, ctx) => {
  f.session.seances.forEach((s, i) => {
    if (s.fin <= s.debut) ctx.addIssue({ code: "custom", message: `Séance ${i + 1} : la fin doit être après le début.` });
  });
});
const schemaPost = z.union([schemaFormation, z.object({ action: z.literal("envoyer_lien"), slug: z.string().min(1) })]);

/** POST : crée ou met à jour une session, ou envoie à chaque inscrit son lien personnel. */
export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const corps = await req.json().catch(() => null);
  const p = corps?.action === "enregistrer" ? schemaFormation.safeParse(corps) : schemaPost.safeParse(corps);
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? "Données invalides." }, { status: 422 });

  try {
    if (p.data.action === "envoyer_lien") {
      const r = await envoyerLienAuxInscrits(p.data.slug);
      return NextResponse.json(r, { status: "erreur" in r ? 409 : 200 });
    }
    const { slug, session, titre, description, lieu, prixFCFA, placesMax, isActive } = p.data;
    const seances = [...session.seances].sort((a, b) => a.debut.localeCompare(b.debut));
    const donnees = { titre, description, lieu, prixFCFA, placesMax, isActive, dateDebut: new Date(seances[0].debut), dateFin: new Date(seances[seances.length - 1].fin) };
    const valeur = { ...session, seances };
    await prisma.$transaction([
      prisma.formation.upsert({ where: { slug }, update: donnees, create: { slug, ...donnees } }),
      prisma.reglage.upsert({ where: { cle: cleSession(slug) }, update: { valeur }, create: { cle: cleSession(slug), valeur } }),
    ]);
    return NextResponse.json({ success: true, slug });
  } catch (e) {
    console.error("POST /api/admin/formations", e);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}

/** DELETE ?slug= : supprime une formation terminée, une fois ses inscriptions supprimées. */
export async function DELETE(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const slug = req.nextUrl.searchParams.get("slug") ?? "";
  const f = await prisma.formation.findUnique({ where: { slug }, include: { _count: { select: { inscriptions: true } } } });
  if (!f) return NextResponse.json({ error: "Formation introuvable." }, { status: 404 });
  if (f.dateFin > new Date()) return NextResponse.json({ error: "Cette formation n'est pas terminée." }, { status: 409 });
  if (f._count.inscriptions) return NextResponse.json({ error: `Supprimez d'abord ses ${f._count.inscriptions} inscription(s).` }, { status: 409 });
  await prisma.$transaction([prisma.formation.delete({ where: { slug } }), prisma.reglage.deleteMany({ where: { cle: cleSession(slug) } })]);
  return NextResponse.json({ success: true });
}
