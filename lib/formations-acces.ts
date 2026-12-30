/**
 * Accès personnel d'un inscrit à sa formation : page /ma-formation/<jeton>.
 * Le jeton est l'identifiant de l'inscription signé (HMAC) : rien à stocker, et il ne se devine pas.
 */
import crypto from "crypto";

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.shiftup.bj").replace(/\/$/, "");

function signature(id: string) {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET manquant.");
  return crypto.createHmac("sha256", secret).update(`ma-formation:${id}`).digest("base64url").slice(0, 32);
}

export const jetonFormation = (inscriptionId: string) => `${inscriptionId}.${signature(inscriptionId)}`;
export const cheminFormation = (inscriptionId: string) => `/ma-formation/${jetonFormation(inscriptionId)}`;
export const lienFormation = (inscriptionId: string) => `${APP_URL}${cheminFormation(inscriptionId)}`;

/** Identifiant de l'inscription si le jeton est authentique, sinon null. */
export function lireJetonFormation(jeton: unknown): string | null {
  if (typeof jeton !== "string" || jeton.length > 120) return null;
  const [id, recu, ...reste] = jeton.split(".");
  if (!id || !recu || reste.length) return null;
  const a = Buffer.from(recu), b = Buffer.from(signature(id));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? id : null;
}
