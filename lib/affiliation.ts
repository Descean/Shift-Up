/**
 * lib/affiliation.ts — Affiliation des clients (comptes rattachés par lien, commissions, soldes).
 *
 * Tout est rangé dans la table Reglage, sans changement de base :
 *   « affiliation »                       règles fixées par la Direction
 *   « affilie:<userId> »                  { accepteLe } : conditions acceptées, le lien fonctionne
 *   « affil-gain:<paiement>:<niveau> »    une commission ; la clé unique empêche de la compter deux fois
 */
import { cookies } from "next/headers";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { REGLES_DEFAUT, partager, type ReglesAffiliation } from "@/lib/affiliation-regles";
import { SECTEUR_MONTAGE } from "@/lib/montage";

export const COOKIE_PARRAIN = "su_parrain";
export const PREFIXE_VERSEMENT = "SU-PARR-";
const CLE = "affiliation", GAIN = "affil-gain:";
const cleAffilie = (id: string) => `affilie:${id}`;

export type Gain = { beneficiaire: string; client: string; prestation: string; niveau: 1 | 2; base: number; taux: number; montant: number; date: string };

export async function lireRegles(): Promise<ReglesAffiliation> {
  const r = await prisma.reglage.findUnique({ where: { cle: CLE } }).catch(() => null);
  return { ...REGLES_DEFAUT, ...((r?.valeur ?? {}) as Partial<ReglesAffiliation>) };
}
export const enregistrerRegles = (valeur: ReglesAffiliation) =>
  prisma.reglage.upsert({ where: { cle: CLE }, update: { valeur }, create: { cle: CLE, valeur } });

export async function conditionsAcceptees(userId: string): Promise<string | null> {
  const r = await prisma.reglage.findUnique({ where: { cle: cleAffilie(userId) } });
  return (r?.valeur as { accepteLe?: string } | undefined)?.accepteLe ?? null;
}
export const accepterConditions = (userId: string) =>
  prisma.reglage.upsert({ where: { cle: cleAffilie(userId) }, update: {}, create: { cle: cleAffilie(userId), valeur: { accepteLe: new Date().toISOString() } } });

/** Compte dont le lien est valable : actif, et conditions acceptées. */
export async function affilieParCode(code?: string | null) {
  if (!code || !/^[A-Za-z0-9_-]{3,40}$/.test(code)) return null;
  const u = await prisma.user.findFirst({ where: { affiliationCode: code, isActive: true }, select: { id: true, affiliationCode: true } });
  return u && (await conditionsAcceptees(u.id)) ? u : null;
}

/** À la création d'un compte client : retient la personne dont il a suivi le lien. N'échoue jamais. */
export async function rattacherParrain(userId: string) {
  try {
    const p = await affilieParCode((await cookies()).get(COOKIE_PARRAIN)?.value);
    if (p && p.id !== userId) await prisma.clientProfile.updateMany({ where: { userId, affiliatedBy: null }, data: { affiliatedBy: p.affiliationCode } });
  } catch (e) { console.error("[affiliation] rattachement", e); }
}

/** Paiement confirmé d'un dossier de montage : commissions du premier et du second niveau. Renvoie le taux appliqué (0 : aucune). N'échoue jamais. */
export async function crediterAffilies(paiement: { id: string; amount: number }, p: { id: string; clientId: string; sector: string | null; amount: number }, partShiftUp: number, tauxOffre?: number): Promise<number> {
  try {
    // Offre d'un prestataire : la part qu'il a fixée, prise sur le prix ; sinon les paliers du montage
    if (tauxOffre === undefined ? p.sector !== SECTEUR_MONTAGE : tauxOffre <= 0) return 0;
    const regles = await lireRegles();
    if (!regles.actif) return 0;
    const parrainDe = async (userId: string) =>
      affilieParCode((await prisma.clientProfile.findUnique({ where: { userId }, select: { affiliatedBy: true } }))?.affiliatedBy);
    const direct = await parrainDe(p.clientId);
    if (!direct || direct.id === p.clientId) return 0;
    const second = await parrainDe(direct.id);
    // Dossier traité par un monteur indépendant : la commission se prend sur la part de SHIFT UP seulement
    const base = Math.round(paiement.amount * partShiftUp);
    const { taux, direct: m1, parrain: m2 } = partager(tauxOffre === undefined ? regles : { ...regles, tranches: [{ des: 0, taux: tauxOffre }] }, Math.max(p.amount, paiement.amount), base);
    const lignes: [string, 1 | 2, number][] = [[direct.id, 1, m1]];
    if (second && second.id !== p.clientId && second.id !== direct.id) lignes.push([second.id, 2, m2]);
    await prisma.reglage.createMany({
      skipDuplicates: true,
      data: lignes.filter((l) => l[2] > 0).map(([beneficiaire, niveau, montant]) => ({
        cle: `${GAIN}${paiement.id}:${niveau}`,
        valeur: { beneficiaire, client: p.clientId, prestation: p.id, niveau, base, taux, montant, date: new Date().toISOString() } satisfies Gain as Prisma.InputJsonValue,
      })),
    });
    return taux;
  } catch (e) { console.error("[affiliation] commission", paiement.id, e); return 0; }
}

export type GainSuivi = Gain & { etat: "attente" | "disponible" | "annule" };

/** Commissions (d'une personne, ou toutes), avec l'état tiré du dossier : disponible une fois livré et payé. */
export async function gainsDe(userId?: string, bd: Prisma.TransactionClient = prisma): Promise<GainSuivi[]> {
  const r = await bd.reglage.findMany({ where: { cle: { startsWith: GAIN }, ...(userId ? { valeur: { path: ["beneficiaire"], equals: userId } } : {}) } });
  const gains = r.map((x) => x.valeur as unknown as Gain);
  const dossiers = await bd.prestation.findMany({ where: { id: { in: [...new Set(gains.map((g) => g.prestation))] } }, select: { id: true, status: true, amount: true, amountPaid: true } });
  const par = new Map(dossiers.map((d) => [d.id, d]));
  return gains.map((g) => {
    const d = par.get(g.prestation);
    const etat = !d || d.status === "ANNULEE" ? "annule" as const : d.status === "TERMINEE" && d.amountPaid + 1 >= d.amount ? "disponible" as const : "attente" as const;
    return { ...g, etat };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

/** Solde : commissions disponibles moins versements demandés ou payés. */
export async function soldeAffilie(userId: string, bd: Prisma.TransactionClient = prisma) {
  const [gains, v] = await Promise.all([
    gainsDe(userId, bd),
    bd.payoutRequest.aggregate({ where: { userId, reference: { startsWith: PREFIXE_VERSEMENT }, status: { in: ["PENDING", "PROCESSING", "PAID"] } }, _sum: { amount: true } }),
  ]);
  const total = (e: GainSuivi["etat"]) => gains.filter((g) => g.etat === e).reduce((s, g) => s + g.montant, 0);
  const verse = v._sum.amount ?? 0;
  return { gains, attente: total("attente"), verse, disponible: Math.max(0, total("disponible") - verse) };
}
