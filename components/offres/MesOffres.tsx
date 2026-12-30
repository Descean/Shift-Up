"use client";

/** Prestataire : publier et régler ses offres. Direction : les valider ou les retirer. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { televerser } from "@/lib/televerser";
import { AFFILIATION_MAX, ARCHITECTURE, CATEGORIES, IMAGES_MAX, libelleCategorie, partOffre, resumeFiche, type Complement, type Media } from "@/lib/offres-regles";

type Offre = { id: string; title: string; description: string; category: string; priceMin: number; duration: string | null; isApproved: boolean; isActive: boolean; updatedAt: string; auteur: string; complement: Complement };
type Donnees = { direction: boolean; independant: boolean; actif: boolean; commission: number; offres: Offre[] };
type Brouillon = { id?: string; titre: string; description: string; categorie: string; prix: string; delai: string; compris: string; affiliation: string; medias: Media[]; video: Media | null; surface: string; niveaux: string; chambres: string; largeur: string; longueur: string; auteur: boolean };
const VIDE: Brouillon = { titre: "", description: "", categorie: ARCHITECTURE, prix: "", delai: "", compris: "", affiliation: "0", medias: [], video: null, surface: "", niveaux: "", chambres: "", largeur: "", longueur: "", auteur: false };
const F = (n: number) => `${Math.round(n).toLocaleString("fr-FR")}\u00a0F`;
const champ = "w-full rounded-xl border border-su-lavande bg-white px-3 py-2.5 text-sm font-normal focus:border-su-bleu focus:outline-none";
const second = "rounded-xl border border-su-lavande px-4 py-2 text-sm font-semibold text-su-nuit hover:border-su-bleu disabled:opacity-50";
const nombre = (v: string) => (Number(v.replace(",", ".")) > 0 ? Number(v.replace(",", ".")) : null);

const depuis = (o: Offre): Brouillon => {
  const f = o.complement.fiche, s = (x?: number | string | null) => (x ? String(x) : "");
  return { id: o.id, titre: o.title, description: o.description, categorie: o.category, prix: String(o.priceMin), delai: o.duration ?? "", compris: o.complement.compris, affiliation: String(Math.round(o.complement.affiliation * 100)), medias: o.complement.medias, video: o.complement.video, surface: s(f.surface), niveaux: s(f.niveaux), chambres: s(f.chambres), largeur: s(f.largeur), longueur: s(f.longueur), auteur: false };
};

export default function MesOffres() {
  const [d, setD] = useState<Donnees | null>(null);
  const [b, setB] = useState<Brouillon | null>(null);
  const [occupe, setOccupe] = useState(false);
  const charger = useCallback(() => fetch("/api/equipe/offres").then((r) => (r.ok ? r.json() : Promise.reject())).then(setD).catch(() => toast.error("Les offres ne s'affichent pas. Rechargez la page.")), []);
  useEffect(() => { void charger(); }, [charger]);

  async function envoyer(methode: string, corps?: unknown, url = "/api/equipe/offres") {
    setOccupe(true);
    try {
      const r = await fetch(url, { method: methode, ...(corps ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) } : {}) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(x.error ?? "Enregistrement impossible."); return false; }
      await charger(); return true;
    } catch { toast.error("Connexion interrompue. Réessayez."); return false; } finally { setOccupe(false); }
  }

  if (!d) return <div className="mx-auto h-80 max-w-5xl animate-pulse rounded-2xl bg-white" />;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-su-lavande pb-5">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold text-su-nuit">{d.direction ? "Offres des prestataires" : "Mes offres"}</h1>
          <p className="mt-1 text-sm text-gray-600">{d.direction ? "Une offre paraît dans le catalogue après votre validation." : "Publiez un plan, une étude ou un autre service à prix fixe. Le client paie tout à la commande ; votre part arrive aussitôt dans « Mes gains », avant que vous commenciez."}</p>
        </div>
        {d.independant && d.actif && !b && <button type="button" onClick={() => setB(VIDE)} className="rounded-xl bg-su-nuit px-5 py-2.5 text-sm font-semibold text-white">Nouvelle offre</button>}
      </div>

      {b && <Formulaire key={b.id ?? "nouvelle"} b={b} setB={setB} commission={d.commission} occupe={occupe} onFermer={() => setB(null)}
        onEnvoyer={async (corps) => { if (await envoyer(b.id ? "PATCH" : "POST", corps)) { setB(null); toast.success("Offre envoyée. Elle paraîtra après validation par SHIFT UP."); } }} />}

      {!d.offres.length && !b && <p className="rounded-2xl border border-su-lavande bg-white p-8 text-center text-sm text-gray-600">Aucune offre pour l&apos;instant.</p>}
      <ul className="space-y-4">
        {d.offres.map((o) => <Ligne key={`${o.id}-${o.updatedAt}`} o={o} d={d} occupe={occupe} envoyer={envoyer} modifier={() => { setB(depuis(o)); window.scrollTo({ top: 0, behavior: "smooth" }); }} />)}
      </ul>
    </div>
  );
}

function Ligne({ o, d, occupe, envoyer, modifier }: { o: Offre; d: Donnees; occupe: boolean; envoyer: (m: string, c?: unknown, u?: string) => Promise<boolean>; modifier: () => void }) {
  const [prix, setPrix] = useState(String(o.priceMin));
  const [part, setPart] = useState(String(Math.round(o.complement.affiliation * 100)));
  const [supprimer, setSupprimer] = useState(false);
  const change = Number(prix) !== o.priceMin || Number(part) !== Math.round(o.complement.affiliation * 100);
  const g = partOffre(Number(prix) || 0, d.commission, (Number(part) || 0) / 100);
  const etat = !o.isApproved ? "En attente de validation" : o.isActive ? "En ligne" : "Retirée du catalogue";
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-su-lavande bg-white p-4 sm:flex-row sm:p-5">
      <div className="h-32 w-full flex-shrink-0 overflow-hidden rounded-xl bg-su-brume sm:w-44">
        {/* eslint-disable-next-line @next/next/no-img-element -- image marquée servie par notre API */}
        {o.complement.medias.length > 0 && <img src={`/api/offres/${o.id}/media/0?v=${o.updatedAt}`} alt="" loading="lazy" className="h-full w-full object-cover" />}
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <p className="font-bold text-su-nuit">{o.title}</p>
          <p className="text-sm text-gray-600">{[libelleCategorie(o.category), resumeFiche(o.complement.fiche), d.direction ? `par ${o.auteur}` : null].filter(Boolean).join(" · ")}</p>
          <p className="text-sm font-semibold text-su-bleu">{etat}</p>
        </div>
        {d.direction ? (
          <>
            <p className="whitespace-pre-line text-sm text-gray-700">{o.description}</p>
            <p className="text-sm text-gray-700"><strong>{F(o.priceMin)}</strong>, livré en {o.duration}. Le prix comprend : {o.complement.compris} Affiliation : {Math.round(o.complement.affiliation * 100)} %.</p>
            {(o.complement.medias.length > 1 || o.complement.video) && <p className="flex flex-wrap gap-3 text-sm">{o.complement.medias.map((_, i) => <a key={i} href={`/api/offres/${o.id}/media/${i}`} target="_blank" rel="noreferrer" className="font-semibold text-su-bleu underline">Vue {i + 1}</a>)}{o.complement.video && <a href={`/api/offres/${o.id}/media/video`} target="_blank" rel="noreferrer" className="font-semibold text-su-bleu underline">Vidéo</a>}</p>}
            <button type="button" disabled={occupe} onClick={() => void envoyer("PATCH", { id: o.id, valider: !o.isApproved })} className={o.isApproved ? second : "rounded-xl bg-su-nuit px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"}>{o.isApproved ? "Retirer du catalogue" : "Publier"}</button>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs font-semibold text-gray-700">Prix (F)<input inputMode="numeric" value={prix} onChange={(e) => setPrix(e.target.value.replace(/\D/g, ""))} className={`${champ} mt-1 w-32`} /></label>
              <label className="text-xs font-semibold text-gray-700">Affiliation (%)<input inputMode="numeric" value={part} onChange={(e) => setPart(e.target.value.replace(/\D/g, "").slice(0, 2))} className={`${champ} mt-1 w-24`} /></label>
              {change && <button type="button" disabled={occupe} onClick={async () => { if (await envoyer("PATCH", { id: o.id, prix: Number(prix), affiliation: Number(part) / 100 })) toast.success("C'est à jour."); }} className="rounded-xl bg-su-nuit px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Enregistrer</button>}
            </div>
            <p className="text-xs text-gray-600">Vous recevez {F(g.sans)} par commande{Number(part) > 0 ? `, ou ${F(g.avec)} quand un affilié amène le client (il reçoit ${F(g.affilie)})` : ""}.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={modifier} className={second}>Modifier</button>
              {o.isApproved && <button type="button" disabled={occupe} onClick={() => void envoyer("PATCH", { id: o.id, enLigne: !o.isActive })} className={second}>{o.isActive ? "Retirer du catalogue" : "Remettre en ligne"}</button>}
              {o.isApproved && o.isActive && <Link href={`/catalogue/${o.id}`} target="_blank" className={second}>Voir la page</Link>}
              {o.isApproved && o.isActive && <button type="button" className={second} onClick={() => navigator.clipboard.writeText(`${window.location.origin}/catalogue/${o.id}`).then(() => toast.success("Lien copié."), () => toast.error("Copie impossible."))}>Copier le lien</button>}
              {supprimer ? <span className="text-sm text-gray-700">Supprimer cette offre ? <button type="button" disabled={occupe} className="ml-1 font-semibold text-red-700 underline" onClick={() => void envoyer("DELETE", undefined, `/api/equipe/offres?id=${o.id}`)}>Oui</button> <button type="button" className="ml-2 underline" onClick={() => setSupprimer(false)}>Non</button></span>
                : <button type="button" className="px-2 text-sm text-gray-600 underline" onClick={() => setSupprimer(true)}>Supprimer</button>}
            </div>
          </>
        )}
      </div>
    </li>
  );
}

function Formulaire({ b, setB, commission, occupe, onFermer, onEnvoyer }: { b: Brouillon; setB: React.Dispatch<React.SetStateAction<Brouillon | null>>; commission: number; occupe: boolean; onFermer: () => void; onEnvoyer: (corps: unknown) => Promise<void> }) {
  const [depot, setDepot] = useState(false);
  const maj = (x: Partial<Brouillon>) => setB((p) => (p ? { ...p, ...x } : p));
  const plan = b.categorie === ARCHITECTURE;
  const g = partOffre(Number(b.prix) || 0, commission, (Number(b.affiliation) || 0) / 100);

  async function deposer(l: FileList | null, video = false) {
    if (!l?.length) return;
    setDepot(true);
    for (const f of Array.from(l).slice(0, video ? 1 : IMAGES_MAX - b.medias.length)) {
      if (!(video ? /^video\// : /^image\/(jpeg|png|webp)$|^application\/pdf$/).test(f.type)) { toast.error(`${f.name} : ${video ? "choisissez une vidéo MP4." : "image JPG, PNG, WebP ou PDF attendue."}`); continue; }
      try {
        const m = { url: (await televerser(f)).url, nom: f.name };
        setB((p) => (p ? (video ? { ...p, video: m } : { ...p, medias: [...p.medias, m] }) : p));
      } catch (e) { toast.error(`${f.name} : ${(e as Error).message}`); }
    }
    setDepot(false);
  }
  const envoyer = (e: React.FormEvent) => {
    e.preventDefault();
    void onEnvoyer({ ...(b.id ? { id: b.id } : {}), titre: b.titre, description: b.description, categorie: b.categorie, prix: Number(b.prix), delai: b.delai, compris: b.compris, affiliation: (Number(b.affiliation) || 0) / 100, medias: b.medias, video: b.video, fiche: { surface: nombre(b.surface), niveaux: b.niveaux || null, chambres: nombre(b.chambres), largeur: nombre(b.largeur), longueur: nombre(b.longueur) }, auteur: b.auteur });
  };
  const L = ({ t, children }: { t: string; children: React.ReactNode }) => <label className="block text-sm font-semibold text-su-nuit">{t}<span className="mt-1 block">{children}</span></label>;

  return (
    <form onSubmit={envoyer} className="space-y-5 rounded-2xl border border-su-lavande bg-white p-5 sm:p-6">
      <h2 className="text-lg font-bold text-su-nuit">{b.id ? "Modifier l'offre" : "Nouvelle offre"}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {L({ t: "Activité", children: <select value={b.categorie} onChange={(e) => maj({ categorie: e.target.value })} className={champ}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select> })}
        {L({ t: "Titre", children: <input required maxLength={100} value={b.titre} onChange={(e) => maj({ titre: e.target.value })} placeholder={plan ? "Ex. Villa basse, 3 chambres et garage" : "Ex. Traduction français-anglais de 10 pages"} className={champ} /> })}
      </div>
      {L({ t: "Description", children: <textarea required rows={4} maxLength={3000} value={b.description} onChange={(e) => maj({ description: e.target.value })} className={champ} /> })}
      {plan && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {([["Largeur parcelle (m)", "largeur"], ["Longueur parcelle (m)", "longueur"], ["Surface bâtie (m²)", "surface"], ["Chambres", "chambres"]] as const).map(([t, k]) => <div key={k}>{L({ t, children: <input inputMode="decimal" value={b[k]} onChange={(e) => maj({ [k]: e.target.value.replace(/[^\d.,]/g, "") })} className={champ} /> })}</div>)}
          {L({ t: "Niveaux", children: <input maxLength={20} value={b.niveaux} onChange={(e) => maj({ niveaux: e.target.value })} placeholder="Ex. R+1" className={champ} /> })}
        </div>
      )}
      {L({ t: "Ce que le prix comprend", children: <textarea required rows={3} maxLength={800} value={b.compris} onChange={(e) => maj({ compris: e.target.value })} placeholder={plan ? "Ex. adaptation à la parcelle, deux séries de modifications, plans PDF et vue 3D" : "Ex. le travail, une relecture, les fichiers Word et PDF"} className={champ} /> })}
      <div>
        <p className="text-sm font-semibold text-su-nuit">{plan ? "Vues du plan et images 3D" : "Images (facultatif)"}</p>
        <p className="text-xs text-gray-600">Le public ne voit que des copies réduites et marquées. Ne mettez pas les plans cotés : le client les reçoit à la livraison.</p>
        <ul className="mt-2 space-y-1 text-sm text-gray-700">
          {b.medias.map((m, i) => <li key={m.url} className="flex items-center justify-between gap-3"><span className="truncate">{i + 1}. {m.nom}{i === 0 && " (image principale)"}</span><span className="flex flex-shrink-0 gap-3 text-xs">{i > 0 && <button type="button" className="underline" onClick={() => maj({ medias: [m, ...b.medias.filter((x) => x !== m)] })}>Mettre en premier</button>}<button type="button" className="underline" onClick={() => maj({ medias: b.medias.filter((x) => x !== m) })}>Retirer</button></span></li>)}
          {b.video && <li className="flex items-center justify-between gap-3"><span className="truncate">Vidéo : {b.video.nom}</span><button type="button" className="text-xs underline" onClick={() => maj({ video: null })}>Retirer</button></li>}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <label className={`${second} cursor-pointer focus-within:border-su-bleu`}>{depot ? "Envoi en cours…" : "Ajouter des images"}<input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" disabled={depot || b.medias.length >= IMAGES_MAX} onChange={(e) => { void deposer(e.target.files); e.target.value = ""; }} /></label>
          <label className={`${second} cursor-pointer focus-within:border-su-bleu`}>{b.video ? "Changer la vidéo" : "Ajouter une vidéo (50 Mo au plus)"}<input type="file" accept="video/mp4,video/webm,video/quicktime" className="sr-only" disabled={depot} onChange={(e) => { void deposer(e.target.files, true); e.target.value = ""; }} /></label>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {L({ t: "Prix (FCFA)", children: <input required inputMode="numeric" value={b.prix} onChange={(e) => maj({ prix: e.target.value.replace(/\D/g, "") })} className={champ} /> })}
        {L({ t: "Délai de livraison", children: <input required maxLength={50} value={b.delai} onChange={(e) => maj({ delai: e.target.value })} placeholder="Ex. 7 jours" className={champ} /> })}
        {L({ t: `Affiliation (0 à ${AFFILIATION_MAX * 100} %)`, children: <input inputMode="numeric" value={b.affiliation} onChange={(e) => maj({ affiliation: e.target.value.replace(/\D/g, "").slice(0, 2) })} className={champ} /> })}
      </div>
      {Number(b.prix) > 0 && <p className="text-sm text-gray-700">SHIFT UP garde {Math.round(commission * 100)} %. Vous recevez <strong>{F(g.sans)}</strong> par commande{Number(b.affiliation) > 0 ? <>, ou <strong>{F(g.avec)}</strong> quand un affilié amène le client : il reçoit {F(g.affilie)}</> : ""}.</p>}
      <label className="flex items-start gap-2 text-sm text-su-nuit"><input type="checkbox" className="mt-1" checked={b.auteur} onChange={(e) => maj({ auteur: e.target.checked })} /> {plan ? "Je suis l'auteur de ce plan et j'ai le droit de le vendre." : "Ce travail est le mien, je le réalise moi-même."}</label>
      <div className="flex gap-2">
        <button type="submit" disabled={occupe || depot || !b.auteur} className="rounded-xl bg-su-nuit px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{occupe ? "Envoi…" : "Envoyer pour validation"}</button>
        <button type="button" onClick={onFermer} className={second}>Annuler</button>
      </div>
    </form>
  );
}
