/**
 * Sessions de formation en ligne : séances, clôture des inscriptions, lien de visioconférence.
 * Stockées dans la table Reglage (clé « formation:<slug> »), sans changement de schéma.
 * Le lien de visioconférence est réservé aux inscrits : ne jamais le passer à une page publique.
 */
import { z } from "zod";

export const FUSEAU = "Africa/Porto-Novo";

/** Valeur des renseignements que le formulaire ne demande plus. */
export const NON_PRECISE = "Non précisé";

export const schemaSession = z.object({
  enLigne: z.boolean().default(true),
  seances: z.array(z.object({ debut: z.string().datetime(), fin: z.string().datetime(), titre: z.string().trim().max(160).default("") })).min(1).max(20),
  cloture: z.string().datetime().nullable().default(null),
  lienVisio: z.union([z.string().trim().url().startsWith("https://"), z.literal("")]).default(""),
});
export type SessionFormation = z.infer<typeof schemaSession>;

export const cleSession = (slug: string) => `formation:${slug}`;

const jour = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: FUSEAU });
const heure = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: FUSEAU });
const h = (iso: string) => heure.format(new Date(iso)).replace(":", "\u00a0h\u00a0").replace("\u00a0h\u00a000", "\u00a0h");

/** « mardi 29 décembre 2026, de 19 h à 21 h » (heure du Bénin) */
export const dateSeance = (s: { debut: string; fin: string }) => `${jour.format(new Date(s.debut))}, de ${h(s.debut)} à ${h(s.fin)}`;
export const dateHeure = (iso: string) => `${jour.format(new Date(iso))} à ${h(iso)}`;

/** Instant à partir duquel on ne peut plus s'inscrire. */
export function finInscriptions(dateDebut: Date, s: SessionFormation | null) {
  const c = s?.cloture ? new Date(s.cloture).getTime() : Infinity;
  return Math.min(c, dateDebut.getTime());
}
