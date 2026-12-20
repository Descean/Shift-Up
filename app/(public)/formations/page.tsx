import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { finInscriptions, FUSEAU } from "@/lib/formations";
import { lireSession } from "@/lib/formations-serveur";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Formations", description: "Formations SHIFT UP ouvertes aux inscriptions." };

/** Adresse courte des affiches : une seule session ouverte → sa page d'inscription. */
export default async function FormationsPage() {
  const now = new Date();
  const toutes = await prisma.formation.findMany({ where: { isActive: true, dateDebut: { gt: now } }, orderBy: { dateDebut: "asc" } });
  const avec = await Promise.all(toutes.map(async (f) => ({ f, fin: finInscriptions(f.dateDebut, await lireSession(f.slug)) })));
  const ouvertes = avec.filter((x) => x.fin > now.getTime()).map((x) => x.f);
  if (ouvertes.length === 1) redirect(`/formations/${ouvertes[0].slug}`);
  const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: FUSEAU });

  return (
    <div className="min-h-screen bg-paper">
      <section className="bg-primary pt-32 pb-16 text-center">
        <h1 className="font-syne font-black text-3xl sm:text-5xl text-white">Formations</h1>
      </section>
      <div className="container-custom max-w-2xl py-12 space-y-4">
        {ouvertes.length === 0 && (
          <p className="text-gray-600">Aucune session n&apos;est ouverte en ce moment. <Link href="/contact" className="text-accent font-semibold underline">Écrivez-nous</Link> pour être prévenu(e) de la prochaine.</p>
        )}
        {ouvertes.map((f) => (
          <Link key={f.id} href={`/formations/${f.slug}`} className="block bg-white rounded-2xl shadow-card p-6 hover:shadow-card-hover">
            <h2 className="font-syne font-bold text-xl text-primary">{f.titre}</h2>
            <p className="text-sm text-gray-600 mt-1">À partir du {fmt.format(f.dateDebut)} · {f.lieu} · {f.prixFCFA.toLocaleString("fr-FR")} FCFA</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
