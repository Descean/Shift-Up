"use client";
import { useState } from "react";
import Link from "next/link";

type Props = {
  avis: { id: string; reference: string; objet: string; autorite: string | null; limite: string | null; prix: string | null };
  courriel: string | null; siteOfficiel: string | null; retrait: string[]; copie: string;
  depart: { nom: string; entreprise: string; telephone: string };
};

const champ = "w-full border border-gray-300 rounded-xl px-4 py-3 text-base text-primary bg-white focus:outline-none focus:ring-2 focus:ring-accent";
const bouton = "inline-flex items-center justify-center min-h-[48px] rounded-xl px-6 py-3 font-semibold text-center";

function ecrire(p: Props, v: { nom: string; entreprise: string; telephone: string }, enCopie: boolean) {
  const payant = p.avis.prix && !/gratuit/i.test(p.avis.prix);
  return [
    "Madame, Monsieur,",
    `${v.entreprise.trim() ? `L'entreprise ${v.entreprise.trim()}` : "Notre entreprise"} souhaite participer à l'appel à concurrence référence ${p.avis.reference}, relatif à : ${p.avis.objet}`,
    `Nous vous prions de bien vouloir nous transmettre le dossier complet par courriel, en réponse à ce message.${payant ? " Merci de nous indiquer comment régler le prix du dossier." : ""}`,
    enCopie ? "Le cabinet SHIFT UP, en copie, nous accompagne. Merci de répondre à tous." : null,
    v.telephone.trim() ? `Vous pouvez nous joindre au ${v.telephone.trim()}.` : null,
    ["Cordialement,", v.nom.trim(), v.entreprise.trim()].filter(Boolean).join("\n"),
  ].filter(Boolean).join("\n\n");
}

export default function CourrielDossier(p: Props) {
  const [v, setV] = useState(p.depart);
  const [enCopie, setEnCopie] = useState(true);
  const [copieFaite, setCopieFaite] = useState(false);
  const sujet = `Demande du dossier d'appel à concurrence ${p.avis.reference}`;
  const texte = ecrire(p, v, enCopie);
  const enc = encodeURIComponent;
  const cc = enCopie ? p.copie : "";
  const mailto = `mailto:${p.courriel}?${cc ? `cc=${enc(cc)}&` : ""}subject=${enc(sujet)}&body=${enc(texte.replace(/\n/g, "\r\n"))}`;
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(p.courriel ?? "")}${cc ? `&cc=${enc(cc)}` : ""}&su=${enc(sujet)}&body=${enc(texte)}`;
  const pret = v.nom.trim().length > 1 && v.entreprise.trim().length > 1;

  async function copier() {
    try { await navigator.clipboard.writeText(`À : ${p.courriel}${cc ? `\nCopie : ${cc}` : ""}\nObjet : ${sujet}\n\n${texte}`); setCopieFaite(true); } catch { setCopieFaite(false); }
  }

  const saisie = (cle: "nom" | "entreprise" | "telephone", label: string, type = "text", auto = "") => (
    <label className="block">
      <span className="block text-sm font-semibold text-primary mb-1.5">{label}</span>
      <input type={type} autoComplete={auto} value={v[cle]} maxLength={120} onChange={(e) => { setV({ ...v, [cle]: e.target.value }); setCopieFaite(false); }} className={champ} />
    </label>
  );

  return (
    <div className="bg-light min-h-screen">
      <section className="bg-primary text-white pt-28 pb-10">
        <div className="container-custom max-w-3xl">
          <h1 className="font-syne font-black text-3xl md:text-4xl">Demander le dossier</h1>
          <p className="text-white/85 mt-4 leading-relaxed">{p.avis.objet}</p>
          <p className="text-white/70 text-sm mt-3">{[p.avis.autorite, `Réf. ${p.avis.reference}`].filter(Boolean).join(", ")}{p.avis.limite && <span className="block mt-1">Dépôt des offres avant le {p.avis.limite}</span>}</p>
        </div>
      </section>

      <div className="container-custom max-w-3xl py-10 space-y-10">
        {p.courriel ? (
          <>
            <section>
              <h2 className="font-syne font-bold text-2xl text-primary mb-5">Vos coordonnées</h2>
              <div className="grid sm:grid-cols-2 gap-5">
                {saisie("nom", "Votre nom", "text", "name")}
                {saisie("entreprise", "Votre entreprise", "text", "organization")}
                {saisie("telephone", "Votre téléphone", "tel", "tel")}
              </div>
            </section>

            <section>
              <h2 className="font-syne font-bold text-2xl text-primary mb-5">Votre courriel</h2>
              <div className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-7 text-primary leading-relaxed break-words">
                <p className="text-sm text-gray-700">À : <strong className="text-primary">{p.courriel}</strong></p>
                {enCopie && <p className="text-sm text-gray-700 mt-1">Copie : {p.copie}</p>}
                <p className="text-sm text-gray-700 mt-1">Objet : {sujet}</p>
                <p className="whitespace-pre-wrap border-t border-gray-200 mt-4 pt-4">{texte}</p>
              </div>
              <label className="flex gap-3 items-start mt-5 text-gray-700 leading-relaxed">
                <input type="checkbox" checked={enCopie} onChange={(e) => { setEnCopie(e.target.checked); setCopieFaite(false); }} className="mt-1.5 w-5 h-5 accent-accent flex-shrink-0" />
                <span>Mettre SHIFT UP en copie. Si l&apos;autorité répond à tous, nous recevons aussi le dossier et nous pouvons le lire avec vous.</span>
              </label>
              {pret ? (
                <div className="flex flex-col sm:flex-row flex-wrap gap-3 mt-6">
                  <a href={mailto} className={`${bouton} bg-primary text-white hover:bg-accent`}>Ouvrir ma messagerie</a>
                  <a href={gmail} target="_blank" rel="noopener noreferrer" className={`${bouton} border border-primary text-primary hover:bg-white`}>Ouvrir dans Gmail</a>
                  <button type="button" onClick={copier} className={`${bouton} border border-gray-300 text-primary hover:bg-white`}>{copieFaite ? "Texte copié" : "Copier le texte"}</button>
                </div>
              ) : <p className="mt-6 font-semibold text-primary">Indiquez votre nom et votre entreprise pour ouvrir le courriel.</p>}
              <p className="text-sm text-gray-600 mt-5 leading-relaxed">Rien ne part sans vous : vous relisez, puis vous envoyez depuis votre boîte. L&apos;adresse a été relevée automatiquement dans l&apos;avis ; si le message vous revient, vérifiez-la dans l&apos;avis officiel.</p>
            </section>
          </>
        ) : p.siteOfficiel ? (
          <section>
            <h2 className="font-syne font-bold text-2xl text-primary mb-3">Le dossier est en ligne</h2>
            <p className="text-gray-700 leading-relaxed mb-5">Il se trouve sur le site de l&apos;organisme. Une inscription gratuite peut être demandée.</p>
            <a href={p.siteOfficiel} target="_blank" rel="noopener noreferrer" className={`${bouton} bg-primary text-white hover:bg-accent`}>Ouvrir le site officiel</a>
          </section>
        ) : <p className="text-gray-700 leading-relaxed">Pour cet avis, le dossier se retire sur place.</p>}

        {p.retrait.length > 0 && !p.siteOfficiel && (
          <section>
            <h2 className="font-syne font-bold text-2xl text-primary mb-3">Retirer le dossier sur place</h2>
            <ul className="space-y-2 text-gray-700 leading-relaxed">{p.retrait.map((x) => <li key={x}>{x}</li>)}</ul>
          </section>
        )}

        <section className="border-t border-gray-200 pt-8">
          <h2 className="font-syne font-bold text-2xl text-primary mb-3">Vous avez le dossier ?</h2>
          <p className="text-gray-700 leading-relaxed mb-5">Confiez-nous le montage de votre offre. La fiche est déjà remplie avec les informations de l&apos;avis.</p>
          <Link href={`/dashboard/client/nouvelle-demande?avis=${p.avis.id}`} className={`${bouton} border border-primary text-primary hover:bg-white`}>Monter le dossier</Link>
        </section>
      </div>
    </div>
  );
}
