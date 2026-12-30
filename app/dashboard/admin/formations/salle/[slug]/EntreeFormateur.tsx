"use client";

import { useState } from "react";
import SalleVideo from "@/components/formations/SalleVideo";

export default function EntreeFormateur({ slug, titre }: { slug: string; titre: string }) {
  const [dedans, setDedans] = useState(false);
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl">
      <h1 className="font-syne font-black text-2xl text-primary">{titre}</h1>
      <p className="text-gray-700 mt-2 leading-relaxed">Vous entrez comme formateur : vous partagez votre écran, coupez les micros et retirez une personne si besoin. Vous pouvez entrer avant la séance pour essayer votre son et votre écran. Les participants, eux, n&apos;entrent qu&apos;à partir de 15 minutes avant le début, s&apos;ils ont tout payé.</p>
      <div className="flex flex-wrap gap-3 mt-6">
        <button type="button" onClick={() => setDedans(true)} className="min-h-[48px] px-6 rounded-xl bg-primary text-white font-semibold hover:bg-accent"><i className="fas fa-video mr-2" aria-hidden />Entrer dans la salle</button>
        {/* Rechargement complet : la caméra et le micro ne sont permis que sur cette page */}
        <a href="/dashboard/admin/formations" className="min-h-[48px] px-6 rounded-xl border border-gray-200 text-primary font-semibold inline-flex items-center">Retour aux inscriptions</a>
      </div>
      {dedans && <SalleVideo entree={{ slug }} titre={titre} onQuitter={() => setDedans(false)} />}
    </div>
  );
}
