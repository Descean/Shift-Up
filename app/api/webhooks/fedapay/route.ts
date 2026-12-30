import { NextRequest, NextResponse } from "next/server";
import { confirmerParTransaction, signatureFedaPayValide } from "@/lib/formations-serveur";

const SUIVIS = ["transaction.approved", "transaction.canceled", "transaction.declined", "transaction.expired", "transaction.transferred"];

/**
 * POST /api/webhooks/fedapay — webhook serveur à serveur de FedaPay (inscriptions aux formations).
 * L'adresse principale, /api/payments/webhook/fedapay, traite aussi les formations :
 * il n'y a pas besoin de déclarer les deux chez FedaPay.
 * Il confirme l'inscription, ou signale l'échec du paiement à l'équipe, même si le participant
 * a fermé son navigateur.
 */
export async function POST(req: NextRequest) {
  const brut = await req.text();
  const secret = process.env.FEDAPAY_WEBHOOK_SECRET;
  if (!secret) {
    console.error("FEDAPAY_WEBHOOK_SECRET non configuré — webhook rejeté.");
    return NextResponse.json({ error: "Configuration manquante." }, { status: 500 });
  }
  if (!signatureFedaPayValide(brut, req.headers.get("x-fedapay-signature"), secret)) {
    return NextResponse.json({ error: "Signature invalide." }, { status: 401 });
  }

  let evt: { name?: string; entity?: { id?: number | string }; data?: Record<string, { id?: number | string } | undefined> };
  try { evt = JSON.parse(brut); } catch { return NextResponse.json({ error: "Corps invalide." }, { status: 400 }); }

  const id = String(evt.entity?.id ?? evt.data?.["v1/transaction"]?.id ?? "");
  if (!SUIVIS.includes(evt.name ?? "") || !id) return NextResponse.json({ received: true });

  try {
    if ((await confirmerParTransaction(id)) === "indisponible") return NextResponse.json({ error: "Vérification impossible." }, { status: 503 }); // FedaPay réessaiera
    return NextResponse.json({ received: true });
  } catch (e) {
    console.error("Webhook FedaPay formations:", e);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
