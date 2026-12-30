/** Offres à prix fixe des prestataires : catégories et formes, sans accès à la base (utilisable côté navigateur). */
import { SECTORS } from "@/lib/catalogue";

export const ARCHITECTURE = "architecture";
export const AUTRE = "autre";
/** Activités ouvertes aux prestataires en plus des domaines de SHIFT UP. */
export const ACTIVITES_EN_PLUS = [
  { id: ARCHITECTURE, label: "Architecture et plans", texte: "Plans de maison, vues 3D, adaptation à la parcelle" },
  { id: AUTRE, label: "Autre prestation intellectuelle", texte: "Traduction, étude, rédaction, cours, conseil…" },
];
export const CATEGORIES = [
  { id: ARCHITECTURE, label: "Architecture et plans" },
  ...SECTORS.map((s) => ({ id: s.id, label: s.label })),
  { id: AUTRE, label: "Autres prestations" },
];
export const libelleCategorie = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? "Autres prestations";

export type Media = { url: string; nom: string };
export type Fiche = { surface?: number | null; niveaux?: string | null; chambres?: number | null; largeur?: number | null; longueur?: number | null };
export type Complement = {
  medias: Media[]; video: Media | null; fiche: Fiche;
  compris: string; // ce que le prix comprend (adaptation, modifications…)
  affiliation: number; // part du prix offerte à la personne qui amène le client, choisie par le prestataire
};
export const COMPLEMENT_VIDE: Complement = { medias: [], video: null, fiche: {}, compris: "", affiliation: 0 };

export const IMAGES_MAX = 10;
export const AFFILIATION_MAX = 0.3;

/** Partage du prix d'une offre, avec ou sans affilié. */
export function partOffre(prix: number, commission: number, affiliation: number) {
  return { sans: Math.round(prix * (1 - commission)), avec: Math.round(prix * (1 - commission - affiliation)), affilie: Math.floor(prix * affiliation) };
}

/** « 12 × 18 m · 140 m² · R+1 · 4 chambres » */
export const resumeFiche = (f: Fiche) => [
  f.largeur && f.longueur ? `Parcelle ${f.largeur} × ${f.longueur} m` : null,
  f.surface ? `${f.surface} m²` : null, f.niveaux || null, f.chambres ? `${f.chambres} chambre${f.chambres > 1 ? "s" : ""}` : null,
].filter(Boolean).join(" · ");
