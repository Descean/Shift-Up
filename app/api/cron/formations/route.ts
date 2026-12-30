/**
 * GET /api/cron/formations — Tâche quotidienne (Vercel Cron) : relit chez FedaPay les inscriptions
 * restées en attente et met à jour celles dont le site n'a pas reçu la nouvelle. Protégée par CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { rattraperInscriptions } from "@/lib/formations-serveur";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await rattraperInscriptions()) });
  } catch (e) {
    console.error("[cron formations]", e);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
