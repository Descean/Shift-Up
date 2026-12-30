"use client";

/** Images (marquées) et vidéo d'une offre. */
import { useState } from "react";

export default function Galerie({ id, titre, nombre, video, version }: { id: string; titre: string; nombre: number; video: boolean; version: number }) {
  const vues: (number | "video")[] = [...Array.from({ length: nombre }, (_, i) => i), ...(video ? ["video" as const] : [])];
  const [vue, setVue] = useState<number | "video">(vues[0] ?? 0);
  if (!vues.length) return null;
  const src = (n: number) => `/api/offres/${id}/media/${n}?v=${version}`;
  return (
    <div>
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl border border-su-lavande bg-su-brume">
        {vue === "video"
          ? <video controls playsInline preload="metadata" className="h-full w-full bg-black" src={`/api/offres/${id}/media/video`} aria-label={`Vidéo : ${titre}`} />
          // eslint-disable-next-line @next/next/no-img-element -- image marquée servie par notre API
          : <img src={src(vue)} alt={`${titre}, vue ${vue + 1}`} className="h-full w-full object-contain" />}
      </div>
      {vues.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {vues.map((v) => (
            <button key={v} type="button" onClick={() => setVue(v)} aria-label={v === "video" ? "Voir la vidéo" : `Voir la vue ${v + 1}`} aria-pressed={vue === v}
              className={`h-16 w-20 flex-shrink-0 overflow-hidden rounded-lg border-2 ${vue === v ? "border-su-bleu" : "border-transparent"}`}>
              {v === "video" ? <span className="flex h-full items-center justify-center bg-su-nuit text-white"><i className="fas fa-play" /></span>
                // eslint-disable-next-line @next/next/no-img-element -- idem
                : <img src={src(v)} alt="" loading="lazy" className="h-full w-full object-cover" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
