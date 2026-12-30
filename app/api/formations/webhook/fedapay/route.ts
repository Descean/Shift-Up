import { after, NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { cheminFormation } from "@/lib/formations-acces";
import { confirmerInscription, echecInscription, motifEchec, PAYES, transactionFedaPay } from "@/lib/formations-serveur";

/**
 * GET /api/formations/webhook/fedapay?inscriptionId={id}&status=…&id={transaction}
 *
 * Retour du navigateur après le paiement. Le paramètre ?status n'est jamais cru :
 * la transaction est relue chez FedaPay avant toute confirmation.
 * Un paiement mobile money encore « pending » n'annule pas l'inscription : le webhook
 * serveur (/api/webhooks/fedapay) la confirmera.
 */
export async function GET(req: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const inscriptionId = req.nextUrl.searchParams.get("inscriptionId");
  const transactionId = req.nextUrl.searchParams.get("id");
  const aller = (chemin: string) => NextResponse.redirect(new URL(chemin, appUrl));

  if (!inscriptionId) return aller("/paiement/echec?type=formation&reason=missing_id");

  try {
    const ins = await prisma.formationInscription.findUnique({ where: { id: inscriptionId }, include: { formation: true } });
    if (!ins) return aller("/paiement/echec?type=formation&reason=not_found");

    const page = `/formations/${ins.formation.slug}`;
    // Seul le payeur connaît sa transaction : il arrive sur son espace personnel
    const espace = `${cheminFormation(ins.id)}?paye=1`;
    if (ins.status === "PAIEMENT_CONFIRME") return aller(transactionId && ins.transactionRef === transactionId ? espace : `${page}?succes=1&ref=${ins.reference}`);
    // La transaction doit être celle créée pour cette inscription
    if (!transactionId || ins.transactionRef !== transactionId) return aller(`${page}?echec=1`);

    const tx = await transactionFedaPay(transactionId);
    if (!tx || tx.status === "pending") return aller(`${page}?attente=1&ref=${ins.reference}`);
    if (!PAYES.includes(tx.status) || tx.amount < ins.montantPaye) {
      const motif = motifEchec(tx.status) ?? `statut FedaPay « ${tx.status || "inconnu"} »`;
      after(() => echecInscription(ins.id, motif));
      return aller(`${page}?echec=1`);
    }
    await confirmerInscription(ins.id);
    return aller(espace);
  } catch (error) {
    console.error("Formations FedaPay retour:", error);
    return aller("/paiement/echec?type=formation&reason=error");
  }
}
