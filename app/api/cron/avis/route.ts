/**
 * GET /api/cron/avis — tâche du matin : l'IA lit d'avance les nouveaux avis (après la collecte de la veille),
 * pour que le résumé soit prêt quand un client ouvre un avis sur WhatsApp. Protégée par CRON_SECRET.
 * Nombre d'avis lus par jour : AVIS_LECTURES_PAR_JOUR (15 par défaut ; 0 = seulement à la demande d'un client).
 */
import { NextRequest, NextResponse } from "next/server";
import { lireNouveauxAvis } from "@/lib/avis-lecture";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  const max = Number(process.env.AVIS_LECTURES_PAR_JOUR ?? 15);
  return NextResponse.json(await lireNouveauxAvis(Number.isFinite(max) ? Math.max(0, max) : 15, Date.now() + 160_000));
}
