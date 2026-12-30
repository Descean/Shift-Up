/**
 * GET  /api/client/affiliation — Lien, règles, solde, commissions et personnes amenées.
 * POST { action: "accepter" }                             — accepte les conditions : le lien devient valable
 * POST { action: "verser", montant, operateur, numero }   — demande de versement Mobile Money
 */
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { baseUrl } from "@/lib/acces";
import { sendAlerteDirection } from "@/lib/email";
import { alerterEquipeWhatsApp } from "@/lib/whatsapp";
import { accepterConditions, conditionsAcceptees, lireRegles, PREFIXE_VERSEMENT, soldeAffilie } from "@/lib/affiliation";

/** « Awa D. » : la personne reconnaît son contact sans que l'on montre son identité complète. */
const nomCourt = (n?: string | null) => { const [a, ...r] = (n ?? "").trim().split(/\s+/); return a ? `${a}${r.length ? ` ${r.at(-1)![0].toUpperCase()}.` : ""}` : "Client"; };

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  const moi = session.user.id;
  const [u, regles, accepteLe, solde, versements] = await Promise.all([
    prisma.user.findUnique({ where: { id: moi }, select: { affiliationCode: true } }),
    lireRegles(), conditionsAcceptees(moi), soldeAffilie(moi),
    prisma.payoutRequest.findMany({ where: { userId: moi, reference: { startsWith: PREFIXE_VERSEMENT } }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const amenes = u?.affiliationCode
    ? await prisma.clientProfile.findMany({ where: { affiliatedBy: u.affiliationCode }, select: { user: { select: { id: true, name: true, createdAt: true } } } })
    : [];
  const noms = new Map(amenes.map((a) => [a.user.id, nomCourt(a.user.name)]));
  return NextResponse.json({
    regles, accepte: Boolean(accepteLe),
    lien: accepteLe && u?.affiliationCode ? `${baseUrl()}/p/${u.affiliationCode}` : null,
    solde: { attente: solde.attente, verse: solde.verse, disponible: solde.disponible },
    gains: solde.gains.slice(0, 100).map((g) => ({ date: g.date, niveau: g.niveau, montant: g.montant, taux: g.taux, etat: g.etat, qui: g.niveau === 1 ? noms.get(g.client) ?? "Client" : "Client d'une personne que vous avez invitée" })),
    amenes: amenes.map((a) => ({ nom: nomCourt(a.user.name), date: a.user.createdAt.toISOString(), gain: solde.gains.filter((g) => g.client === a.user.id && g.niveau === 1 && g.etat !== "annule").reduce((s, g) => s + g.montant, 0) })).sort((a, b) => b.date.localeCompare(a.date)),
    versements: versements.map((v) => ({ id: v.id, date: v.createdAt.toISOString(), montant: v.amount, statut: v.status, note: v.notes })),
  });
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accepter") }),
  z.object({
    action: z.literal("verser"),
    montant: z.number().int().positive(),
    operateur: z.enum(["MTN_MOMO", "MOOV_MONEY", "CELTIIS"]),
    numero: z.string().transform((v) => v.replace(/[\s.-]/g, "").replace(/^(\+?229)?/, "+229")).pipe(z.string().regex(/^\+22901\d{8}$/, "Numéro Mobile Money à 10 chiffres, commençant par 01.")),
  }),
]);

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  const moi = session.user.id;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? "Requête invalide." }, { status: 422 });
  const regles = await lireRegles();
  if (p.data.action === "accepter") {
    if (!regles.actif) return NextResponse.json({ error: "L'affiliation est fermée pour le moment." }, { status: 409 });
    await accepterConditions(moi);
    return NextResponse.json({ ok: true });
  }
  const { montant, operateur, numero } = p.data;
  if (montant < regles.minimum) return NextResponse.json({ error: `Le versement minimum est de ${regles.minimum.toLocaleString("fr-FR")} F.` }, { status: 422 });
  const reference = `${PREFIXE_VERSEMENT}${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  try {
    // Lecture du solde et demande dans la même transaction : deux demandes simultanées ne passent pas
    const refus = await prisma.$transaction(async (t) => {
      if (await t.payoutRequest.findFirst({ where: { userId: moi, reference: { startsWith: PREFIXE_VERSEMENT }, status: { in: ["PENDING", "PROCESSING"] } }, select: { id: true } })) return "Une demande de versement est déjà en cours.";
      const { disponible } = await soldeAffilie(moi, t);
      if (montant > disponible) return `Solde disponible : ${disponible.toLocaleString("fr-FR")} F.`;
      await t.payoutRequest.create({ data: { userId: moi, amount: montant, mobileProvider: operateur, mobileNumber: numero, reference } });
      return null;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (refus) return NextResponse.json({ error: refus }, { status: 409 });
  } catch (e) {
    console.error("[affiliation] versement", e);
    return NextResponse.json({ error: "Demande non enregistrée. Réessayez." }, { status: 503 });
  }
  const nom = session.user.name ?? session.user.email ?? "";
  await Promise.allSettled([
    sendAlerteDirection({ titre: "Demande de versement d'une commission d'affiliation", lignes: [["Personne", nom], ["Montant", `${montant.toLocaleString("fr-FR")} F`], ["Mobile Money", `${operateur} ${numero}`], ["Référence", reference]] }),
    alerterEquipeWhatsApp("Versement affiliation", `${nom} — ${montant.toLocaleString("fr-FR")} F`),
  ]);
  return NextResponse.json({ ok: true }, { status: 201 });
}
