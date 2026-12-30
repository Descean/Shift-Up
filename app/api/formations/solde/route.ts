import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ratelimit";
import { lireJetonFormation } from "@/lib/formations-acces";
import { ouvrirPaiementSolde } from "@/lib/formations-serveur";

/** POST { jeton } : ouvre le paiement du solde d'une inscription réservée avec un acompte. */
export async function POST(req: NextRequest) {
  const id = lireJetonFormation((await req.json().catch(() => null))?.jeton);
  if (!id) return NextResponse.json({ error: "Lien invalide." }, { status: 404 });
  const { allowed } = await rateLimit(`solde:${id}`, { limit: 10, windowMs: 15 * 60 * 1000 });
  if (!allowed) return NextResponse.json({ error: "Trop de tentatives. Réessayez dans quelques minutes." }, { status: 429 });
  try {
    const r = await ouvrirPaiementSolde(id);
    return "erreur" in r ? NextResponse.json({ error: r.erreur }, { status: 409 }) : NextResponse.json(r);
  } catch (e) {
    console.error("[formations] solde", e);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
