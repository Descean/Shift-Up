import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { z } from "zod";
import { confirmerInscription, solderHorsLigne, supprimerInscription } from "@/lib/formations-serveur";

const schema = z.union([
  z.object({ status: z.enum(["EN_ATTENTE_PAIEMENT", "PAIEMENT_CONFIRME", "ANNULEE"]) }),
  z.object({ soldeRecu: z.literal(true) }), // solde encaissé hors du site
]);

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role || !["ADMIN", "DEVELOPER"].includes(session.user.role)) return null;
  return session;
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  try {
    const { id } = await params;
    const body = await req.json();
    const demande = schema.parse(body);

    const prev = await prisma.formationInscription.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!prev) return NextResponse.json({ error: "Inscription introuvable." }, { status: 404 });

    if ("soldeRecu" in demande) {
      return (await solderHorsLigne(id)) ? NextResponse.json({ success: true }) : NextResponse.json({ error: "Aucun solde à enregistrer pour cette inscription." }, { status: 409 });
    }
    const { status } = demande;

    // Confirmation manuelle : même envoi (e-mail, WhatsApp) que pour un paiement en ligne
    const updated = status === "PAIEMENT_CONFIRME"
      ? await confirmerInscription(id)
      : await prisma.formationInscription.update({ where: { id }, data: { status } });

    return NextResponse.json({ success: true, inscription: updated });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: "Données invalides." }, { status: 422 });
    console.error("Update inscription error:", err);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}

/** Suppression définitive d'une inscription. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  return (await supprimerInscription((await params).id)) ? NextResponse.json({ success: true }) : NextResponse.json({ error: "Inscription introuvable." }, { status: 404 });
}
