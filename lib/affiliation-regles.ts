/**
 * Règles de l'affiliation, sans accès à la base (utilisables côté navigateur).
 *
 * La commission vient toujours d'un dossier de montage payé par un client : rien pour une simple
 * inscription, aucun droit d'entrée, deux niveaux au plus (celui qui amène le client, puis la
 * personne qui l'avait lui-même invité). La loi béninoise n° 2016-25 interdit la vente « à la boule de neige ».
 */
export type Tranche = { des: number; taux: number }; // frais de montage à partir de `des` FCFA
export type ReglesAffiliation = {
  actif: boolean;
  tranches: Tranche[];
  partParrain: number; // part de la commission qui revient au second niveau (0,2 = 20 %)
  minimum: number; // versement minimum
};

export const REGLES_DEFAUT: ReglesAffiliation = {
  actif: true,
  tranches: [{ des: 0, taux: 0.1 }, { des: 100_000, taux: 0.2 }, { des: 500_000, taux: 0.3 }],
  partParrain: 0.2,
  minimum: 5_000,
};

/** Taux de commission d'un dossier selon ses frais de montage. */
export const tauxPour = (r: ReglesAffiliation, frais: number) =>
  [...r.tranches].sort((a, b) => b.des - a.des).find((t) => frais >= t.des)?.taux ?? 0;

/** Partage d'un paiement : l'arrondi se fait vers le bas, au franc près. */
export function partager(r: ReglesAffiliation, frais: number, base: number) {
  const taux = tauxPour(r, frais);
  return { taux, direct: Math.floor(base * taux * (1 - r.partParrain) + 1e-6), parrain: Math.floor(base * taux * r.partParrain + 1e-6) };
}

export const CONDITIONS = [
  "La commission porte uniquement sur les frais de montage que votre client paie. Une inscription seule ne rapporte rien.",
  "L'affiliation est gratuite : personne ne doit payer pour y entrer, ni acheter quoi que ce soit.",
  "Vous n'amenez pas un dossier si vous travaillez pour l'autorité contractante concernée ou si vous intervenez dans l'attribution du marché.",
  "Vous ne promettez à personne qu'un marché sera gagné, et vous n'envoyez pas de messages en masse.",
  "Une commission devient disponible quand le dossier est livré et entièrement payé. Si le dossier est annulé, elle est annulée aussi.",
];
