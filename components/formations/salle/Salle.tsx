"use client";

/**
 * Écran de la salle vidéo.
 * Participant : il voit le formateur (ou son écran) et lui seul ; il entend ceux qui prennent la parole.
 * Formateur : il voit tout le monde, les mains levées et les messages reçus.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Appareil, Message, Moteur, Personne } from "./moteur";

const initiales = (nom: string) => nom.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
const prenom = (nom: string) => nom.split(/\s+/)[0];

export default function Salle({ moteur, titre, groupe, onQuitter }: { moteur: Moteur; titre: string; groupe: boolean; onQuitter: () => void }) {
  const e = useSyncExternalStore(moteur.abonner, moteur.etat, moteur.etat);
  const [panneau, setPanneau] = useState<"messages" | "reglages" | null>(null);
  const [lus, setLus] = useState(0);
  const [sonBloque, setSonBloque] = useState(false);
  const [relance, setRelance] = useState(0);
  const moi = e.personnes.find((p) => p.moi);
  const formateur = moi?.formateur ?? false;
  const autres = e.personnes.filter((p) => !p.moi);
  const recus = e.messages.filter((m) => !m.moi).length;
  const nonLus = panneau === "messages" ? 0 : recus - lus;
  const ouvrir = (p: "messages" | "reglages") => { setLus(recus); setPanneau(panneau === p ? null : p); };

  if (e.phase !== "dedans" || !moi) {
    return (
      <Cadre>
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-5 px-6">
          <p className="text-lg max-w-md" role="status">{e.phase === "coupee" ? e.motif : "Ouverture de la salle…"}</p>
          <button type="button" onClick={onQuitter} className="min-h-[44px] px-5 rounded-xl bg-white text-primary font-semibold">{e.phase === "coupee" ? "Retour" : "Annuler"}</button>
        </div>
      </Cadre>
    );
  }

  const orateur = autres.find((p) => p.id === e.parle && p.micro && !p.formateur);
  const partage = Boolean(moi.ecran);
  return (
    <Cadre>
      <header className="flex items-center gap-3 px-4 h-14 flex-shrink-0">
        <span className="font-syne font-black tracking-tight">SHIFT UP</span>
        <span className="text-white/70 text-sm truncate flex-1 border-l border-white/20 pl-3">{titre}</span>
        {formateur && <span className="text-sm text-white/80 whitespace-nowrap"><i className="fas fa-user-group mr-2" aria-hidden />{autres.length}<span className="hidden sm:inline"> participant{autres.length > 1 ? "s" : ""}</span></span>}
        <button type="button" onClick={onQuitter} className="min-h-[40px] px-4 rounded-xl bg-red-700 hover:bg-red-800 font-semibold text-sm">Quitter</button>
      </header>

      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 min-h-0 relative flex flex-col px-3 sm:px-4">
          {formateur ? <VueFormateur moi={moi} autres={autres} parle={e.parle} moteur={moteur} /> : <VueParticipant moi={moi} autres={autres} groupe={groupe} parle={e.parle} />}
          <div className="absolute inset-x-0 bottom-2 flex flex-col items-center gap-2 px-4 pointer-events-none">
            {!formateur && !groupe && orateur && <p className="rounded-full bg-black/70 px-4 py-2 text-sm" role="status"><i className="fas fa-volume-high mr-2 text-su-ciel" aria-hidden />{prenom(orateur.nom)} parle</p>}
            {e.invite && !moi.micro && (
              <div className="pointer-events-auto rounded-2xl bg-white text-primary px-5 py-4 flex flex-wrap items-center justify-center gap-3 shadow-lg" role="alert">
                <span className="font-semibold">Le formateur vous donne la parole.</span>
                <button type="button" onClick={() => moteur.micro(true)} className="min-h-[44px] px-4 rounded-xl bg-primary text-white font-semibold">Activer mon micro</button>
                <button type="button" onClick={moteur.effacerInvite} className="min-h-[44px] px-3 underline text-sm">Pas maintenant</button>
              </div>
            )}
            {sonBloque && <button type="button" onClick={() => { setSonBloque(false); setRelance((n) => n + 1); }} className="pointer-events-auto min-h-[44px] px-5 rounded-xl bg-white text-primary font-semibold shadow-lg"><i className="fas fa-volume-high mr-2" aria-hidden />Activer le son</button>}
            {e.avis && <p className="pointer-events-auto rounded-xl bg-white text-primary px-4 py-3 text-sm max-w-md text-center" role="alert">{e.avis}</p>}
          </div>
        </main>
        {panneau && (
          <aside className="absolute sm:static inset-x-0 top-14 bottom-[84px] z-10 sm:w-[340px] bg-white text-primary sm:rounded-2xl sm:mr-4 flex flex-col min-h-0">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
              <h2 className="font-syne font-bold">{panneau === "reglages" ? "Micro et caméra" : formateur ? "Messages" : groupe ? "Messages" : "Écrire au formateur"}</h2>
              <button type="button" onClick={() => { setLus(recus); setPanneau(null); }} aria-label="Fermer" className="w-10 h-10 rounded-full hover:bg-gray-100"><i className="fas fa-xmark" aria-hidden /></button>
            </div>
            {panneau === "messages"
              ? <Messages messages={e.messages} moteur={moteur} aide={formateur ? "Vos messages sont lus par tous les participants." : groupe ? "Vos messages sont lus par tout le groupe." : "Seul le formateur lit ce que vous écrivez."} />
              : <Reglages moteur={moteur} />}
          </aside>
        )}
      </div>

      <nav aria-label="Commandes" className="h-[84px] flex-shrink-0 flex items-center justify-center gap-1.5 sm:gap-3 px-2">
        <Commande icone={moi.micro ? "microphone" : "microphone-slash"} actif={moi.micro} onClick={() => moteur.micro(!moi.micro)}>{moi.micro ? "Couper" : "Parler"}</Commande>
        <Commande icone={moi.camera ? "video" : "video-slash"} actif={moi.camera} onClick={() => moteur.camera(!moi.camera)}>Caméra</Commande>
        {formateur
          ? <Commande icone="display" actif={partage} onClick={() => moteur.partager(!partage)}>{partage ? "Arrêter" : "Mon écran"}</Commande>
          : <Commande icone="hand" actif={moi.main} onClick={() => moteur.main(!moi.main)}>{moi.main ? "Baisser" : "Lever la main"}</Commande>}
        {formateur && <Commande icone="volume-xmark" onClick={() => moteur.couperMicro(autres.filter((p) => p.micro).map((p) => p.id))}>Silence</Commande>}
        <Commande icone="message" actif={panneau === "messages"} pastille={nonLus} onClick={() => ouvrir("messages")}>{formateur || groupe ? "Messages" : "Écrire"}</Commande>
        <Commande icone="gear" actif={panneau === "reglages"} onClick={() => ouvrir("reglages")}>Réglages</Commande>
      </nav>

      {autres.map((p) => <Son key={p.id} piste={p.audio} relance={relance} onBloque={() => setSonBloque(true)} />)}
      {autres.filter((p) => p.formateur).map((p) => <Son key={`e${p.id}`} piste={p.sonEcran} relance={relance} onBloque={() => setSonBloque(true)} />)}
    </Cadre>
  );
}

function Cadre({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 z-[10000] bg-primary text-white flex flex-col" role="dialog" aria-modal="true" aria-label="Salle vidéo">{children}</div>;
}

// ─── Côté participant ───────────────────────────────────────────────────────

function VueParticipant({ moi, autres, groupe, parle }: { moi: Personne; autres: Personne[]; groupe: boolean; parle: string | null }) {
  const f = autres.find((p) => p.formateur);
  return (
    <>
      <div className="flex-1 min-h-0 relative rounded-2xl overflow-hidden bg-black/30">
        {!f ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center gap-2 px-6">
            <p className="font-syne font-bold text-xl">Le formateur n&apos;est pas encore là</p>
            <p className="text-white/75">Restez ici : son image s&apos;affiche dès qu&apos;il arrive.</p>
          </div>
        ) : f.ecran ? (
          <>
            <Video piste={f.ecran} className="absolute inset-0 w-full h-full object-contain" />
            <div className="absolute right-3 top-3 w-28 sm:w-52 aspect-video rounded-xl overflow-hidden shadow-lg ring-1 ring-white/30"><Vignette p={f} compact /></div>
          </>
        ) : <Vignette p={f} large />}
        {moi.camera && <div className="absolute right-3 bottom-3 w-24 sm:w-40 aspect-video rounded-xl overflow-hidden shadow-lg ring-1 ring-white/30"><Vignette p={moi} compact /></div>}
      </div>
      {groupe && (
        <ul className="flex gap-2 overflow-x-auto py-2 flex-shrink-0" aria-label="Le groupe">
          {autres.filter((p) => !p.formateur).map((p) => <li key={p.id} className="w-32 aspect-video rounded-xl overflow-hidden flex-shrink-0"><Vignette p={p} compact parle={p.id === parle} /></li>)}
        </ul>
      )}
    </>
  );
}

// ─── Côté formateur ─────────────────────────────────────────────────────────

function VueFormateur({ moi, autres, parle, moteur }: { moi: Personne; autres: Personne[]; parle: string | null; moteur: Moteur }) {
  const ranges = useMemo(() => [...autres].sort((a, b) => Number(b.main) - Number(a.main) || a.nom.localeCompare(b.nom, "fr")), [autres]);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-1">
      {moi.ecran && <p className="rounded-xl bg-white text-primary px-4 py-3 mb-3 text-sm font-semibold" role="status">Les participants voient votre écran. Vous pouvez passer sur votre document.</p>}
      <ul className="grid gap-3 grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(210px,1fr))]">
        <li className="aspect-video rounded-xl overflow-hidden ring-2 ring-su-ciel"><Vignette p={moi} /></li>
        {ranges.map((p) => (
          <li key={p.id} className={`relative aspect-video rounded-xl overflow-hidden group ${p.main ? "ring-2 ring-amber-400" : ""}`}>
            <Vignette p={p} parle={p.id === parle && p.micro} />
            <div className="absolute top-1.5 right-1.5 flex gap-1.5">
              <button type="button" onClick={() => { if (window.confirm(`Retirer ${p.nom} de la salle ?`)) moteur.retirer(p.id); }} aria-label={`Retirer ${p.nom}`} title="Retirer de la salle" className="rounded-lg bg-black/60 w-8 h-8 text-xs sm:opacity-0 group-hover:opacity-100 focus:opacity-100"><i className="fas fa-xmark" aria-hidden /></button>
              {p.main && <button type="button" onClick={() => moteur.donnerParole(p.id)} className="rounded-lg bg-amber-400 text-primary px-2.5 min-h-[32px] text-xs font-bold whitespace-nowrap"><i className="fas fa-hand mr-1.5" aria-hidden /><span className="sr-only sm:not-sr-only">Donner la </span>parole</button>}
              {p.micro && <button type="button" onClick={() => moteur.couperMicro([p.id])} aria-label={`Couper le micro de ${p.nom}`} title="Couper son micro" className="rounded-lg bg-black/60 w-8 h-8 text-xs"><i className="fas fa-microphone-slash" aria-hidden /></button>}
            </div>
          </li>
        ))}
      </ul>
      {autres.length === 0 && <p className="text-white/75 mt-6 text-center">Personne n&apos;est encore entré. Essayez votre micro et votre écran en attendant.</p>}
    </div>
  );
}

// ─── Éléments communs ───────────────────────────────────────────────────────

function Vignette({ p, large = false, compact = false, parle = false }: { p: Personne; large?: boolean; compact?: boolean; parle?: boolean }) {
  return (
    <div className={`relative w-full h-full bg-accent ${parle ? "outline outline-2 -outline-offset-2 outline-su-ciel" : ""}`}>
      {p.video
        ? <Video piste={p.video} miroir={p.moi} className="absolute inset-0 w-full h-full object-cover" />
        : <span className={`absolute inset-0 flex items-center justify-center font-syne font-bold text-white ${large ? "text-7xl" : "text-2xl"}`} aria-hidden>{initiales(p.nom)}</span>}
      {!compact && (
        <span className="absolute left-2 bottom-2 max-w-[calc(100%-16px)] truncate rounded-lg bg-black/60 px-2.5 py-1 text-xs sm:text-sm">
          <i className={`fas fa-${p.micro ? "microphone" : "microphone-slash"} mr-2 text-xs ${p.micro ? "" : "opacity-60"}`} aria-hidden />{p.moi ? "Vous" : p.nom}{p.formateur && !p.moi ? ", formateur" : ""}
        </span>
      )}
      {compact && !p.formateur && <span className="absolute left-1.5 bottom-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px]">{p.moi ? "Vous" : prenom(p.nom)}</span>}
    </div>
  );
}

function Video({ piste, miroir = false, className }: { piste: MediaStreamTrack; miroir?: boolean; className: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (v) { v.srcObject = new MediaStream([piste]); v.play().catch(() => undefined); }
  }, [piste]);
  return <video ref={ref} autoPlay playsInline muted className={`${className} ${miroir ? "-scale-x-100" : ""}`} />;
}

function Son({ piste, relance, onBloque }: { piste?: MediaStreamTrack; relance: number; onBloque: () => void }) {
  const ref = useRef<HTMLAudioElement>(null);
  const bloque = useRef(onBloque);
  useEffect(() => { bloque.current = onBloque; });
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    a.srcObject = piste ? new MediaStream([piste]) : null;
    if (piste) a.play().catch((x: Error) => { if (x.name === "NotAllowedError") bloque.current(); });
  }, [piste, relance]);
  return <audio ref={ref} autoPlay playsInline />;
}

function Commande({ icone, actif = false, pastille = 0, onClick, children }: { icone: string; actif?: boolean; pastille?: number; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={actif} className="relative flex flex-col items-center gap-1 w-[62px] sm:w-[84px] text-[11px] sm:text-xs text-white/90 leading-tight">
      <span className={`w-12 h-11 rounded-xl flex items-center justify-center text-base ${actif ? "bg-white text-primary" : "bg-white/15 hover:bg-white/25"}`}><i className={`fas fa-${icone}`} aria-hidden /></span>
      <span className="whitespace-nowrap">{children}</span>
      {pastille > 0 && <span className="absolute -top-1 right-1 sm:right-3 min-w-[20px] h-5 px-1 rounded-full bg-amber-400 text-primary font-bold text-xs flex items-center justify-center" aria-label={`${pastille} non lus`}>{pastille}</span>}
    </button>
  );
}

function Messages({ messages, moteur, aide }: { messages: Message[]; moteur: Moteur; aide: string }) {
  const [texte, setTexte] = useState("");
  const fin = useRef<HTMLLIElement>(null);
  useEffect(() => { fin.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  return (
    <>
      <ul className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 text-sm" aria-live="polite">
        {messages.map((m) => <li key={m.id}><strong className="block">{m.moi ? "Vous" : m.de}{m.duFormateur && !m.moi ? ", formateur" : ""}</strong><span className="whitespace-pre-wrap break-words text-gray-700">{m.texte}</span></li>)}
        <li ref={fin} aria-hidden />
      </ul>
      <form className="p-3 border-t border-gray-200" onSubmit={(ev) => { ev.preventDefault(); if (texte.trim()) { moteur.ecrire(texte.trim()); setTexte(""); } }}>
        <p className="text-xs text-gray-600 mb-2">{aide}</p>
        <div className="flex gap-2">
          <input value={texte} onChange={(ev) => setTexte(ev.target.value)} maxLength={1000} aria-label="Votre message" placeholder="Votre message" className="flex-1 min-w-0 rounded-xl border border-gray-300 px-3 min-h-[44px] text-base outline-none focus:border-accent" />
          <button type="submit" aria-label="Envoyer" className="w-11 rounded-xl bg-primary text-white"><i className="fas fa-paper-plane" aria-hidden /></button>
        </div>
      </form>
    </>
  );
}

function Reglages({ moteur }: { moteur: Moteur }) {
  const [liste, setListe] = useState<Appareil[] | null>(null);
  useEffect(() => { moteur.appareils().then(setListe, () => setListe([])); }, [moteur]);
  if (!liste) return <p className="p-4 text-sm text-gray-600">Recherche des appareils…</p>;
  return (
    <div className="p-4 space-y-4 text-sm">
      {(["micro", "camera"] as const).map((g) => {
        const x = liste.filter((a) => a.genre === g);
        return (
          <label key={g} className="block"><span className="block font-semibold mb-1">{g === "micro" ? "Micro" : "Caméra"}</span>
            {x.length
              ? <select className="w-full rounded-xl border border-gray-300 px-3 min-h-[44px] bg-white" onChange={(ev) => { const a = x.find((y) => y.id === ev.target.value); if (a) moteur.choisir(a); }}>{x.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}</select>
              : <span className="text-gray-600">Aucun appareil trouvé.</span>}
          </label>
        );
      })}
    </div>
  );
}
