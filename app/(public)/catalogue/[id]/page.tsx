import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Galerie from "@/components/offres/Galerie";
import { titreFont } from "@/components/site/Gabarit";
import { offrePublique } from "@/lib/offres";
import { ARCHITECTURE, libelleCategorie, resumeFiche } from "@/lib/offres-regles";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const o = await offrePublique((await params).id);
  if (!o) return { title: "Offre introuvable" };
  const description = o.description.slice(0, 160);
  return { title: o.title, description, openGraph: { title: o.title, description, ...(o.complement.medias.length ? { images: [{ url: `/api/offres/${o.id}/media/0` }] } : {}) } };
}

export default async function FicheOffre({ params }: Props) {
  const o = await offrePublique((await params).id);
  if (!o) notFound();
  const plan = o.category === ARCHITECTURE;
  const fiche = resumeFiche(o.complement.fiche);
  const version = o.updatedAt.getTime();

  return (
    <div className="min-h-screen bg-white pb-24 pt-28">
      <div className="mx-auto max-w-[1150px] px-5">
        <Link href={`/catalogue?c=${o.category}`} className="text-sm font-semibold text-su-bleu hover:underline"><i className="fas fa-arrow-left mr-2 text-xs" />{libelleCategorie(o.category)}</Link>
        <div className="mt-5 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0 space-y-8">
            <Galerie id={o.id} titre={o.title} nombre={o.complement.medias.length} video={Boolean(o.complement.video)} version={version} />
            <div>
              <h1 className={`${titreFont} text-3xl font-extrabold leading-tight text-su-nuit`}>{o.title}</h1>
              {fiche && <p className="mt-2 font-semibold text-su-bleu">{fiche}</p>}
              <div className="mt-4 flex items-center justify-between gap-4 lg:hidden">
                <p className="text-xl font-extrabold text-su-nuit">{o.priceMin.toLocaleString("fr-FR")} FCFA</p>
                <Link href={`/dashboard/client/commander/${o.id}`} className="rounded-xl bg-su-nuit px-5 py-3 text-sm font-bold text-white">{plan ? "Choisir ce plan" : "Commander"}</Link>
              </div>
              <p className="mt-4 whitespace-pre-line leading-relaxed text-gray-700">{o.description}</p>
            </div>
            <div>
              <h2 className={`${titreFont} text-xl font-bold text-su-nuit`}>Ce que le prix comprend</h2>
              <p className="mt-2 whitespace-pre-line leading-relaxed text-gray-700">{o.complement.compris}</p>
            </div>
            {plan && (
              <div>
                <h2 className={`${titreFont} text-xl font-bold text-su-nuit`}>Et le permis de construire ?</h2>
                <p className="mt-2 leading-relaxed text-gray-700">Acheter ce plan ne donne pas le permis. Au Bénin, un rez-de-chaussée sans dalle de 150 m² au plus se demande sans architecte. Au-delà, faites établir et signer le dossier par un architecte. <a href="https://dialogue.finances.bj/actualites/GUIDE_%20Permis_de_construire_B.pdf" target="_blank" rel="noopener noreferrer" className="font-semibold text-su-bleu underline">Lire le guide officiel</a></p>
              </div>
            )}
          </div>
          <aside className="rounded-2xl border border-su-lavande p-6 shadow-sm lg:sticky lg:top-28">
            <p className={`${titreFont} text-3xl font-extrabold text-su-nuit`}>{o.priceMin.toLocaleString("fr-FR")} FCFA</p>
            <p className="mt-1 text-sm text-gray-600">Par {o.auteur}{o.duration ? `, livré en ${o.duration}` : ""}</p>
            <Link href={`/dashboard/client/commander/${o.id}`} className="mt-5 flex w-full justify-center rounded-xl bg-su-nuit py-4 font-bold text-white hover:bg-su-cadet">{plan ? "Choisir ce plan" : "Commander"}</Link>
            <ol className="mt-5 list-decimal space-y-2 pl-5 text-sm text-gray-700">
              <li>{plan ? "Vous envoyez le plan topographique de votre parcelle et vos changements." : "Vous expliquez votre besoin et joignez vos documents."}</li>
              <li>Vous payez en ligne : Mobile Money ou carte.</li>
              <li>{plan ? "L'auteur adapte le plan à votre terrain." : "Le prestataire fait le travail."} Vous échangez avec lui dans votre espace.</li>
              <li>Vous téléchargez vos fichiers, ou vous demandez une correction.</li>
            </ol>
          </aside>
        </div>
      </div>
    </div>
  );
}
