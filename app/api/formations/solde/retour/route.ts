import { NextRequest, NextResponse } from "next/server";
import { cheminFormation, lireJetonFormation } from "@/lib/formations-acces";
import { verifierSolde } from "@/lib/formations-serveur";

/**
 * GET /api/formations/solde/retour?jeton=…&id={transaction} — retour du navigateur après le paiement du solde.
 * Le statut annoncé dans l'adresse n'est jamais cru : la transaction est relue chez FedaPay.
 */
export async function GET(req: NextRequest) {
  const base = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const id = lireJetonFormation(req.nextUrl.searchParams.get("jeton"));
  if (!id) return NextResponse.redirect(new URL("/formations", base));
  let etat = "attente";
  try {
    const r = await verifierSolde(req.nextUrl.searchParams.get("id") ?? "");
    if (r === "paye" || r === "echec") etat = r;
  } catch (e) {
    console.error("[formations] retour solde", e);
  }
  return NextResponse.redirect(new URL(`${cheminFormation(id)}?solde=${etat}`, base));
}
