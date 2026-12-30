/**
 * POST /api/offres/commander { offreId, consigne, fichiers, telephone } — Commande d'une offre à prix fixe.
 * Le prix vient toujours de la base. Le client paie la totalité, puis le prestataire commence.
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { rateLimit } from "@/lib/ratelimit";
import { isSafe } from "@/lib/validation";
import { fichierDe } from "@/lib/montage-serveur";
import { offrePublique, type InstantaneOffre } from "@/lib/offres";
import { ARCHITECTURE, libelleCategorie } from "@/lib/offres-regles";
import { alerterEquipeWhatsApp } from "@/lib/whatsapp";

const schema = z.object({
  offreId: z.string().min(1).max(40),
  consigne: z.string().trim().max(3000).refine(isSafe, "Contenu non autorisé.").default(""),
  telephone: z.string().trim().min(8, "Indiquez votre téléphone.").max(30),
  fichiers: z.array(z.object({ url: z.string().url().max(500), nom: z.string().max(200) })).max(8).default([]),
});

export async function POST(req: NextRequest) {
  const s = await getServerSession(authOptions);
  if (!s?.user?.id) return NextResponse.json({ error: "Connectez-vous pour commander." }, { status: 401 });
  if (s.user.role !== "CLIENT") return NextResponse.json({ error: "Commandez avec un compte client." }, { status: 403 });
  const moi = s.user.id;
  const { allowed } = await rateLimit(`commande:${moi}`, { limit: 10, windowMs: 60 * 60 * 1000 });
  if (!allowed) return NextResponse.json({ error: "Trop de commandes à la suite. Réessayez plus tard." }, { status: 429 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? "Vérifiez le formulaire." }, { status: 422 });
  const d = p.data;
  if (d.fichiers.some((f) => !fichierDe(f.url, moi))) return NextResponse.json({ error: "Fichier non reconnu : déposez-le à nouveau." }, { status: 422 });
  const o = await offrePublique(d.offreId);
  if (!o) return NextResponse.json({ error: "Cette offre n'est plus disponible." }, { status: 404 });
  const plan = o.category === ARCHITECTURE;
  if (plan && !d.fichiers.length) return NextResponse.json({ error: "Joignez le plan topographique de votre parcelle." }, { status: 422 });
  if (!plan && d.consigne.length < 10) return NextResponse.json({ error: "Expliquez votre besoin en quelques mots." }, { status: 422 });

  const etapes = plan
    ? ["Étude de votre parcelle", "Plan adapté à votre terrain", "Livraison des plans"]
    : ["Réalisation", "Livraison"];
  const instantane: InstantaneOffre = { id: o.id, affiliation: o.complement.affiliation };
  const pr = await prisma.prestation.create({
    data: {
      clientId: moi, assignedToId: o.apporteurId, sector: libelleCategorie(o.category), customService: o.title,
      brief: d.consigne || null, phone: d.telephone, attachments: d.fichiers.map((f) => f.url), deadline: null,
      status: "EN_ATTENTE_PAIEMENT", amount: o.priceMin,
      quote: { items: [{ label: o.title, amount: o.priceMin }], total: o.priceMin, deposit: o.priceMin, resume: o.complement.compris, livrables: [] },
      plan: { phases: etapes.map((title, order) => ({ title, description: "", order })) },
      customFields: { origine: "catalogue", fichiers: d.fichiers, offrePrestataire: instantane } as unknown as Prisma.InputJsonValue,
    },
  });
  await prisma.auditLog.create({ data: { userId: moi, action: "PRESTATION_CREATED", entity: "Prestation", entityId: pr.id, details: { origine: "catalogue", offre: o.id, prix: o.priceMin } } }).catch(() => {});
  await alerterEquipeWhatsApp("Commande au catalogue", `${s.user.name ?? s.user.email ?? "Client"} — ${o.title} — ${o.priceMin.toLocaleString("fr-FR")} F, à payer`).catch(() => {});
  return NextResponse.json({ id: pr.id }, { status: 201 });
}
