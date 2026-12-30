import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { rateLimit } from "@/lib/ratelimit";
import { dateHeure, MARGE_SALLE, seanceCourante } from "@/lib/formations";
import { lireJetonFormation } from "@/lib/formations-acces";
import { chargerInscription, lireSession, resteDu } from "@/lib/formations-serveur";
import { ouvrirSalle, salleConfiguree } from "@/lib/salle-video";

const refus = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * POST /api/formations/salle — Entrer dans la salle vidéo.
 * { jeton } : un inscrit, seulement s'il a tout payé et si la salle est ouverte ;
 * { slug }  : le formateur (administrateur connecté), à tout moment.
 */
export async function POST(req: NextRequest) {
  const corps = await req.json().catch(() => null);
  try {
    if (typeof corps?.slug === "string") {
      const admin = await getServerSession(authOptions);
      if (!admin?.user?.role || !["ADMIN", "DEVELOPER"].includes(admin.user.role)) return refus("Accès refusé.", 403);
      const formation = await prisma.formation.findUnique({ where: { slug: corps.slug } });
      if (!formation) return refus("Formation introuvable.", 404);
      return await entrer(formation, { nom: admin.user.name || "Formateur", formateur: true });
    }

    const id = lireJetonFormation(corps?.jeton);
    const ins = id ? await chargerInscription(id) : null;
    if (!ins) return refus("Lien invalide.", 404);
    const { allowed } = await rateLimit(`salle:${ins.id}`, { limit: 40, windowMs: 15 * 60 * 1000 });
    if (!allowed) return refus("Trop de tentatives. Réessayez dans quelques minutes.", 429);
    if (ins.status !== "PAIEMENT_CONFIRME") return refus("Cette inscription n'est pas confirmée.", 403);
    if ((await resteDu(ins)) > 0) return refus("Réglez d'abord le solde pour entrer dans la salle.", 402);
    return await entrer(ins.formation, { id: ins.id, nom: `${ins.prenom} ${ins.nom}`, formateur: false });
  } catch (e) {
    console.error("[formations] salle", e);
    return refus("La salle vidéo ne répond pas. Réessayez dans un instant.", 502);
  }
}

async function entrer(f: { slug: string; placesMax: number }, personne: { id?: string; nom: string; formateur: boolean }) {
  const session = await lireSession(f.slug);
  if (!session?.enLigne) return refus("Cette formation n'a pas de salle vidéo.", 409);
  const maintenant = Date.now();
  const s = seanceCourante(session, maintenant);
  if (!s) return refus("Toutes les séances sont terminées.", 410);
  if (!personne.formateur && maintenant < s.ouvre) return refus(`La salle ouvre ${dateHeure(new Date(s.ouvre).toISOString())}.`, 425);
  // Lien extérieur (Google Meet, Zoom…) enregistré par l'administrateur : il remplace la salle du site
  if (session.lienVisio) return NextResponse.json({ moteur: "lien", url: session.lienVisio });
  if (!salleConfiguree()) return refus("La salle vidéo n'est pas encore branchée. Écrivez-nous sur WhatsApp.", 503);
  const finSalle = Math.max(...session.seances.map((x) => new Date(x.fin).getTime())) + MARGE_SALLE;
  // Le formateur peut entrer la veille pour essayer : son accès dure au moins trois heures
  const finAcces = personne.formateur ? Math.min(finSalle, Math.max(s.ferme, maintenant + 3 * 3_600_000)) : s.ferme;
  return NextResponse.json(await ouvrirSalle({ slug: f.slug, places: f.placesMax + 2, finSalle, finAcces, vue: session.vue, personne }));
}
