import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { confirmerInscription, signatureFedaPayValide, transactionFedaPay } from "@/lib/formations-serveur";

/**
 * POST /api/webhooks/fedapay — webhook serveur à serveur de FedaPay (inscriptions aux formations).
 * À déclarer chez FedaPay : URL = https://www.shiftup.bj/api/webhooks/fedapay ;
 * la clé du webhook va dans FEDAPAY_WEBHOOK_SECRET (Vercel).
 * Il confirme l'inscription même si le participant ferme son navigateur après avoir payé.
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
  if (evt.name !== "transaction.approved" || !id) return NextResponse.json({ received: true });

  try {
    const ins = await prisma.formationInscription.findFirst({ where: { transactionRef: id, status: { not: "PAIEMENT_CONFIRME" } } });
    if (!ins) return NextResponse.json({ received: true });
    const tx = await transactionFedaPay(id);
    if (!tx) return NextResponse.json({ error: "Vérification impossible." }, { status: 503 }); // FedaPay réessaiera
    if (tx.status === "approved" && tx.amount >= ins.montantPaye) await confirmerInscription(ins.id);
    return NextResponse.json({ received: true });
  } catch (e) {
    console.error("Webhook FedaPay formations:", e);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
