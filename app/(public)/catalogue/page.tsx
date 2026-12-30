import type { Metadata } from "next";
import Link from "next/link";
import { BandeauTitre, titreFont } from "@/components/site/Gabarit";
import { offresPubliques } from "@/lib/offres";
import { ARCHITECTURE, CATEGORIES, libelleCategorie, resumeFiche } from "@/lib/offres-regles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Plans de maison et services à prix fixe",
  description: "Choisissez un plan de maison ou un service, le prix est affiché. Votre plan est adapté à votre parcelle.",
};

export default async function Catalogue({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const toutes = await offresPubliques();
  const presentes = CATEGORIES.filter((x) => toutes.some((o) => o.category === x.id));
  const choix = presentes.some((x) => x.id === c) ? c : undefined;
  const offres = choix ? toutes.filter((o) => o.category === choix) : toutes;

  return (
    <div className="min-h-screen">
      <BandeauTitre titre="Des plans et des services," accent="le prix affiché."
        texte="Choisissez, payez en ligne et suivez le travail dans votre espace. Un plan de maison vous plaît ? Envoyez le plan topographique de votre terrain : son auteur l'adapte à votre parcelle." />
      <section className="bg-white pb-24 pt-10">
        <div className="mx-auto max-w-[1150px] px-5">
          {presentes.length > 1 && (
            <nav aria-label="Catégories" className="mb-8 flex flex-wrap gap-2">
              {[{ id: "", label: "Tout" }, ...presentes].map((x) => (
                <Link key={x.id} href={x.id ? `/catalogue?c=${x.id}` : "/catalogue"} aria-current={(choix ?? "") === x.id ? "page" : undefined}
                  className={`rounded-full border px-4 py-2 text-sm font-semibold ${(choix ?? "") === x.id ? "border-su-nuit bg-su-nuit text-white" : "border-su-lavande text-su-nuit hover:border-su-bleu"}`}>{x.label}</Link>
              ))}
            </nav>
          )}
          {!offres.length && (
            <div className="rounded-2xl border border-su-lavande p-8 text-center">
              <p className="font-bold text-su-nuit">Les premières offres arrivent bientôt.</p>
              <p className="mt-2 text-sm text-gray-600">Vous êtes architecte, juriste, comptable, formateur ? Publiez les vôtres.</p>
              <Link href="/travailler-avec-nous" className="mt-5 inline-flex rounded-xl bg-su-nuit px-5 py-2.5 text-sm font-semibold text-white">Devenir prestataire</Link>
            </div>
          )}
          <ul className="grid list-none gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {offres.map((o) => (
              <li key={o.id}>
                <Link href={`/catalogue/${o.id}`} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-su-lavande bg-white transition hover:border-su-ciel hover:shadow-md">
                  <div className="relative aspect-[4/3] bg-su-brume">
                    {o.complement.medias.length > 0
                      // eslint-disable-next-line @next/next/no-img-element -- image marquée servie par notre API
                      ? <img src={`/api/offres/${o.id}/media/0?v=${o.updatedAt.getTime()}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                      : <span className="flex h-full items-center justify-center text-4xl text-su-ciel"><i className="fas fa-briefcase" /></span>}
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <h2 className={`${titreFont} text-lg font-bold leading-snug text-su-nuit`}>{o.title}</h2>
                    <p className="mt-1 text-sm text-gray-600">{(o.category === ARCHITECTURE && resumeFiche(o.complement.fiche)) || libelleCategorie(o.category)}</p>
                    <p className="mt-auto pt-4 text-lg font-extrabold text-su-nuit">{o.priceMin.toLocaleString("fr-FR")} FCFA</p>
                    <p className="text-xs text-gray-600">Par {o.auteur}{o.duration ? `, livré en ${o.duration}` : ""}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
