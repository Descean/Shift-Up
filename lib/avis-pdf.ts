/**
 * Adresse du PDF officiel d'un avis (sans accès à la base : utilisable côté navigateur).
 *
 * Le portail SIGMAP remplace par « ? » les accents « combinants » des noms de fichiers
 * (« Mate?riels » pour « Matériels ») : tout ce qui suit est alors pris pour un paramètre et la page
 * répond « Introuvable ». On remet l'accent, le plus probable d'abord.
 */
const ACCENTS: Record<string, string[]> = {
  e: ["\u0301", "\u0300", "\u0302"], a: ["\u0300", "\u0302"], u: ["\u0300", "\u0302"], i: ["\u0302", "\u0308"], o: ["\u0302"], c: ["\u0327"],
};
const FICHIER_SIGMAP = /^https?:\/\/bi\.marches-publics\.bj\/.*\/fichiers\//i;

/** Adresses possibles, de la plus probable à la moins probable (vide si le lien est inutilisable). */
export function adressesPdf(brut?: string | null): string[] {
  if (!brut) return [];
  let l = [brut.replace(/&(amp;)?#0?39;/g, "'").replace(/#/g, "%23")];
  if (FICHIER_SIGMAP.test(brut)) {
    for (let i; (i = l[0].indexOf("?")) >= 0;) {
      const choix = ACCENTS[l[0][i - 1]?.toLowerCase()] ?? ["%3F"];
      l = choix.flatMap((c) => l.map((x) => x.replace("?", c))).slice(0, 12);
    }
  }
  return l.flatMap((x) => {
    try {
      const u = new URL(x);
      return u.protocol === "https:" || u.protocol === "http:" ? [u.toString()] : [];
    } catch { return []; }
  });
}
