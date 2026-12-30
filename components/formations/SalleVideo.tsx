"use client";

/** Salle vidéo en plein écran. Avec lib/salle-video.ts, seul fichier qui connaît Daily. */
import { useEffect, useRef, useState } from "react";
import type { DailyCall } from "@daily-co/daily-js";

type Entree = { jeton: string } | { slug: string };

export default function SalleVideo({ entree, titre, onQuitter }: { entree: Entree; titre: string; onQuitter: () => void }) {
  const cadre = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("Ouverture de la salle…");
  const [erreur, setErreur] = useState(false);
  const corps = JSON.stringify(entree);
  const quitter = useRef(onQuitter);
  useEffect(() => { quitter.current = onQuitter; });

  useEffect(() => {
    let appel: DailyCall | null = null, annule = false;
    const echec = (m: string) => { if (!annule) { setMessage(m); setErreur(true); } };
    (async () => {
      const r = await fetch("/api/formations/salle", { method: "POST", headers: { "Content-Type": "application/json" }, body: corps });
      const x = await r.json().catch(() => ({}));
      if (annule) return;
      if (!r.ok) return echec(x.error ?? "La salle n'a pas pu s'ouvrir.");
      if (x.moteur === "lien") { window.location.href = x.url; return; }
      const { default: Daily } = await import("@daily-co/daily-js");
      await Daily.getCallInstance()?.destroy();
      if (annule || !cadre.current) return;
      appel = Daily.createFrame(cadre.current, {
        url: x.url, token: x.jeton, lang: "fr", showLeaveButton: true, showFullscreenButton: true,
        iframeStyle: { width: "100%", height: "100%", border: "0" },
      });
      const pret = () => { if (!annule) setMessage(""); };
      appel.on("loaded", pret); appel.on("joining-meeting", pret); appel.on("joined-meeting", pret);
      appel.on("left-meeting", () => { if (!annule) quitter.current(); });
      appel.on("error", (e) => {
        const type = (e as { error?: { type?: string } })?.error?.type;
        echec(type === "ejected" ? "Vous avez été déconnecté : votre lien vient d'être ouvert sur un autre appareil, ou la séance est terminée."
          : type === "meeting-full" ? "La salle est pleine."
          : "La connexion à la salle a été coupée. Vérifiez votre connexion et entrez de nouveau.");
      });
      await appel.join();
    })().catch((e) => { console.error(e); echec("La salle n'a pas pu s'ouvrir. Vérifiez votre connexion et réessayez."); });
    return () => { annule = true; void appel?.destroy(); };
  }, [corps]);

  return (
    <div className="fixed inset-0 z-[10000] bg-primary text-white flex flex-col" role="dialog" aria-modal="true" aria-label={`Salle vidéo : ${titre}`}>
      <div ref={cadre} className={erreur ? "hidden" : "flex-1 min-h-0"} />
      {message && (
        <div className="absolute inset-0 bg-primary flex flex-col items-center justify-center text-center gap-5 px-6">
          <p className="text-lg max-w-md" role="status">{message}</p>
          <button type="button" onClick={onQuitter} className="min-h-[44px] px-5 rounded-xl bg-white text-primary font-semibold">{erreur ? "Retour" : "Annuler"}</button>
        </div>
      )}
    </div>
  );
}
