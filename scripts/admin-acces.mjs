/**
 * scripts/admin-acces.mjs — Reprendre la main sur le compte administrateur et remettre les tests à zéro.
 *
 * À lancer sur le PC (jamais sur Vercel), avec le fichier .env ou .env.local contenant DATABASE_URL
 * de la base de production :
 *
 *   node scripts/admin-acces.mjs --mot-de-passe "UnMotDePasseSolide" --email nouvelle@adresse.bj
 *
 * Ce que fait le script :
 *   1. Retrouve le compte administrateur (par --ancien-email, sinon le premier compte ADMIN).
 *   2. Lui donne un mot de passe (connexion par « mot de passe » sur /connexion, sans e-mail).
 *   3. Si --email est donné : remplace l'adresse de connexion par celle-ci (adresse à laquelle on a accès).
 *   4. Désactive le 2FA du compte (au cas où), le marque vérifié et actif.
 *   5. Avec --purger --confirmer : supprime tous les autres comptes (clients de test, monteurs de test…)
 *      et leurs demandes, paiements, messages. Les comptes ADMIN et DEVELOPER, et ceux listés dans
 *      --garder, sont conservés. Formations, offres de recrutement, réglages ne sont pas touchés.
 *
 * Options :
 *   --mot-de-passe "…"      nouveau mot de passe de l'admin (8 caractères minimum)
 *   --email a@b.c            nouvelle adresse de connexion de l'admin
 *   --ancien-email a@b.c     adresse actuelle de l'admin (défaut : premier compte ADMIN trouvé)
 *   --purger --confirmer     supprimer les autres comptes (les deux options sont obligatoires)
 *   --garder a@b.c,d@e.f     adresses à ne pas supprimer lors de la purge
 */

import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// ── Chargement de .env.local puis .env (sans dépendance externe) ────────────
for (const f of [".env.local", ".env"]) {
  const p = path.resolve(process.cwd(), f);
  if (!fs.existsSync(p)) continue;
  for (const ligne of fs.readFileSync(p, "utf8").split("\n")) {
    const m = ligne.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL introuvable : place-toi dans le dossier du projet avec un .env ou .env.local.");
  process.exit(1);
}

// ── Lecture des options ─────────────────────────────────────────────────────
const args = process.argv.slice(2);
const opt = (nom) => { const i = args.indexOf(`--${nom}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (nom) => args.includes(`--${nom}`);

const motDePasse = opt("mot-de-passe");
const nouvelEmail = opt("email")?.trim().toLowerCase();
const ancienEmail = opt("ancien-email")?.trim().toLowerCase();
const purger = flag("purger");
const confirmer = flag("confirmer");
const garder = (opt("garder") ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

if (!motDePasse && !nouvelEmail && !purger) {
  console.error("Rien à faire : donne au moins --mot-de-passe, --email ou --purger --confirmer.");
  process.exit(1);
}
if (motDePasse && motDePasse.length < 8) {
  console.error("Le mot de passe doit faire au moins 8 caractères.");
  process.exit(1);
}
if (purger && !confirmer) {
  console.error("La purge supprime des comptes et leurs données : ajoute --confirmer pour l'exécuter.");
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  // ── 1. Le compte administrateur ──────────────────────────────────────────
  const admin = ancienEmail
    ? await prisma.user.findUnique({ where: { email: ancienEmail } })
    : await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });

  if (!admin) {
    console.error(ancienEmail ? `Aucun compte avec l'adresse ${ancienEmail}.` : "Aucun compte ADMIN en base.");
    process.exit(1);
  }
  console.log(`Compte administrateur : ${admin.email} (${admin.role}, id ${admin.id})`);

  // ── 2–4. Mot de passe, adresse, 2FA ──────────────────────────────────────
  const donnees = { role: "ADMIN", isActive: true, emailVerified: admin.emailVerified ?? new Date(), totpEnabled: false, totpSecret: null };
  if (motDePasse) donnees.password = await bcrypt.hash(motDePasse, 12);
  if (nouvelEmail && nouvelEmail !== admin.email) {
    const occupe = await prisma.user.findUnique({ where: { email: nouvelEmail } });
    if (occupe) {
      console.error(`L'adresse ${nouvelEmail} est déjà utilisée par un autre compte (${occupe.role}). Supprime-le d'abord (purge) ou choisis une autre adresse.`);
      process.exit(1);
    }
    donnees.email = nouvelEmail;
    donnees.emailVerified = new Date();
  }
  await prisma.user.update({ where: { id: admin.id }, data: donnees });
  // Les sessions ouvertes et les liens de connexion en attente sont invalidés
  await prisma.session.deleteMany({ where: { userId: admin.id } });
  await prisma.passwordResetToken.deleteMany({ where: { userId: admin.id } });

  console.log("  ✓ 2FA désactivé, compte vérifié et actif");
  if (motDePasse) console.log("  ✓ mot de passe enregistré — connexion sur /connexion, onglet « mot de passe »");
  if (donnees.email) console.log(`  ✓ adresse de connexion : ${donnees.email}`);

  // ── 5. Purge des autres comptes ──────────────────────────────────────────
  if (!purger) return;

  const emailsGardes = new Set([admin.email, donnees.email, ...garder].filter(Boolean));
  const aSupprimer = await prisma.user.findMany({
    where: { role: { notIn: ["ADMIN", "DEVELOPER"] }, email: { notIn: [...emailsGardes] } },
    select: { id: true, email: true, role: true },
  });
  if (aSupprimer.length === 0) { console.log("Aucun autre compte à supprimer."); return; }

  console.log(`\nSuppression de ${aSupprimer.length} compte(s) :`);
  for (const u of aSupprimer) console.log(`  – ${u.email} (${u.role})`);
  const ids = aSupprimer.map((u) => u.id);

  await prisma.$transaction(async (tx) => {
    // Ce qui dépend des demandes de ces comptes
    const prestations = await tx.prestation.findMany({ where: { clientId: { in: ids } }, select: { id: true } });
    const pIds = prestations.map((p) => p.id);
    const paiements = await tx.payment.deleteMany({ where: { OR: [{ userId: { in: ids } }, { prestationId: { in: pIds } }] } });
    await tx.prestation.updateMany({ where: { assignedToId: { in: ids } }, data: { assignedToId: null } });
    const demandes = await tx.prestation.deleteMany({ where: { id: { in: pIds } } }); // phases, livrables, notifications : en cascade

    // Ce qui dépend des comptes eux-mêmes
    await tx.payoutRequest.deleteMany({ where: { userId: { in: ids } } });
    const messages = await tx.message.deleteMany({ where: { OR: [{ senderId: { in: ids } }, { recipientId: { in: ids } }] } });
    await tx.chatSession.updateMany({ where: { userId: { in: ids } }, data: { userId: null } });
    await tx.auditLog.updateMany({ where: { userId: { in: ids } }, data: { userId: null } });
    const comptes = await tx.user.deleteMany({ where: { id: { in: ids } } }); // profils, entreprises, sessions… : en cascade

    console.log(`\n  ✓ ${demandes.count} demande(s), ${paiements.count} paiement(s), ${messages.count} message(s), ${comptes.count} compte(s) supprimés`);
  }, { timeout: 60_000 });
}

main()
  .catch((e) => { console.error("Échec :", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
