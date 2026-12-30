"use client";

/** Entrée dans la salle vidéo : demande l'accès au site, ouvre le moteur, puis affiche la salle. */
import { useEffect, useRef, useState } from "react";
import Salle from "./salle/Salle";
import type { Moteur } from "./salle/moteur";

type Entree = { jeton: string } | { slug: string };

export default function SalleVideo({ entree, titre, onQuitter }: { entree: Entree; titre: string; onQuitter: () => void }) {
  const [salle, setSalle] = useState<{ moteur: Moteur; groupe: boolean } | null>(null);
  const [erreur, setErreur] = useState("");
  const corps = JSON.stringify(entree);
  const bouton = useRef<HTMLButtonElement>(null);
  useEffect(() => { bouton.current?.focus(); }, []);

  useEffect(() => {
    let moteur: Moteur | null = null, annule = false;
    (async () => {
      const r = await fetch("/api/formations/salle", { method: "POST", headers: { "Content-Type": "application/json" }, body: corps });
      const x = await r.json().catch(() => ({}));
      if (annule) return;
      if (!r.ok) { setErreur(x.error ?? "La salle n'a pas pu s'ouvrir."); return; }
      if (x.moteur === "lien") { window.location.href = x.url; return; }
      const { entrerDaily } = await import("./salle/moteur-daily");
      if (annule) return;
      moteur = await entrerDaily({ url: x.url, jeton: x.jeton, formateur: x.formateur, prive: x.vue === "formateur" });
      if (annule) { void moteur.quitter(); return; }
      setSalle({ moteur, groupe: x.vue === "groupe" });
    })().catch((e) => { console.error(e); if (!annule) setErreur("La salle n'a pas pu s'ouvrir. Vérifiez votre connexion et réessayez."); });
    return () => { annule = true; void moteur?.quitter(); };
  }, [corps]);

  if (salle) return <Salle moteur={salle.moteur} titre={titre} groupe={salle.groupe} onQuitter={onQuitter} />;
  return (
    <div className="fixed inset-0 z-[10000] bg-primary text-white flex flex-col items-center justify-center text-center gap-5 px-6" role="dialog" aria-modal="true" aria-label={`Salle vidéo : ${titre}`}>
      <p className="text-lg max-w-md" role="status">{erreur || "Ouverture de la salle…"}</p>
      <button ref={bouton} type="button" onClick={onQuitter} className="min-h-[44px] px-5 rounded-xl bg-white text-primary font-semibold">{erreur ? "Retour" : "Annuler"}</button>
    </div>
  );
}
