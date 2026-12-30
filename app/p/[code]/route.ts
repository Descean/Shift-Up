/**
 * GET /p/<code> — Lien d'affiliation. Retient pendant 90 jours la personne qui l'a partagé ;
 * le compte client ouvert ensuite lui est rattaché. Mène à la demande de montage.
 */
import { NextRequest, NextResponse } from "next/server";
import { affilieParCode, COOKIE_PARRAIN, lireRegles } from "@/lib/affiliation";

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const a = (await lireRegles()).actif ? await affilieParCode((await params).code) : null;
  const r = NextResponse.redirect(new URL("/services/souscrire", req.url));
  if (a) r.cookies.set(COOKIE_PARRAIN, a.affiliationCode, { maxAge: 90 * 24 * 3600, path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  return r;
}
