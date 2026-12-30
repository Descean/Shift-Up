/**
 * GET  /api/admin/affiliation — Règles et commissions par personne (ADMIN : mouvements d'argent)
 * POST /api/admin/affiliation — Enregistre les règles. Les commissions déjà acquises ne changent pas.
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { enregistrerRegles, gainsDe, lireRegles, PREFIXE_VERSEMENT } from "@/lib/affiliation";

async function admin() {
  const s = await getServerSession(authOptions);
  return s?.user?.id && s.user.role === "ADMIN" ? s : null;
}

export async function GET() {
  if (!(await admin())) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const [regles, gains, inscrits, amenes, verses] = await Promise.all([
    lireRegles(), gainsDe(),
    prisma.reglage.findMany({ where: { cle: { startsWith: "affilie:" } }, select: { cle: true } }),
    prisma.clientProfile.groupBy({ by: ["affiliatedBy"], where: { affiliatedBy: { not: null } }, _count: true }),
    prisma.payoutRequest.groupBy({ by: ["userId"], where: { reference: { startsWith: PREFIXE_VERSEMENT }, status: "PAID" }, _sum: { amount: true } }),
  ]);
  const users = await prisma.user.findMany({ where: { id: { in: inscrits.map((i) => i.cle.slice(8)) } }, select: { id: true, name: true, email: true, affiliationCode: true } });
  const somme = (id: string, etat: string) => gains.filter((g) => g.beneficiaire === id && g.etat === etat).reduce((s, g) => s + g.montant, 0);
  return NextResponse.json({
    regles,
    affilies: users.map((u) => ({
      id: u.id, nom: u.name ?? u.email, email: u.email, clients: amenes.find((a) => a.affiliatedBy === u.affiliationCode)?._count ?? 0,
      attente: somme(u.id, "attente"), acquis: somme(u.id, "disponible"), verse: verses.find((v) => v.userId === u.id)?._sum.amount ?? 0,
    })).sort((a, b) => b.acquis + b.attente - a.acquis - a.attente || b.clients - a.clients),
  });
}

const schema = z.object({
  actif: z.boolean(),
  tranches: z.array(z.object({ des: z.number().int().min(0), taux: z.number().min(0).max(0.5) })).min(1).max(6)
    .refine((t) => t.some((x) => x.des === 0), "Une tranche doit commencer à 0.")
    .refine((t) => new Set(t.map((x) => x.des)).size === t.length, "Deux tranches commencent au même montant."),
  partParrain: z.number().min(0).max(0.5),
  minimum: z.number().int().min(500).max(100_000),
});

export async function POST(req: NextRequest) {
  const s = await admin();
  if (!s) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? "Réglages invalides." }, { status: 422 });
  const regles = { ...p.data, tranches: [...p.data.tranches].sort((a, b) => a.des - b.des) };
  await enregistrerRegles(regles);
  await prisma.auditLog.create({ data: { userId: s.user.id, action: "AFFILIATION_REGLES", entity: "Reglage", entityId: "affiliation", details: regles } });
  return NextResponse.json({ regles });
}
