"use client";

import { useState, useId, isValidElement, cloneElement } from "react";
import Image from "next/image";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import toast from "react-hot-toast";
import { HCaptchaField } from "@/components/ui/HCaptchaField";

// ─── Props ────────────────────────────────────────────────────────────────────
export interface FormationHighlight {
  icon: string;
  text: string;
}

export interface FormationSession {
  formationId: string;
  label: string;        // "Présentiel" | "En ligne"
  icon: string;         // icône Font Awesome représentant le mode
  dateDebut: string;
  dateFin: string;
  lieu: string;         // ex: "Présentiel · Cotonou, Bénin" ou "En ligne · Classe virtuelle"
  prixFCFA: number;
  placesRestantes: number;
  badge?: string;       // ex: "Meilleure offre"
  terminee?: boolean;   // session commencée ou passée : inscription fermée
}

export interface FormationProps {
  id: string;
  titre: string;
  description: string;
  dateDebut: string;
  dateFin: string;
  lieu: string;
  prixFCFA: number;
  placesRestantes: number;
  terminee?: boolean;
  dureeJours?: number;
  // Sélecteur de sessions (optionnel — affiche un picker si présent)
  sessions?: FormationSession[];
  // Contenu riche (optionnel)
  about?: string;
  highlights?: FormationHighlight[];
  heroImage?: string;
  audience?: string[];
  inclusText?: string;
  whatsapp?: string; // format local, ex: "01 40 80 91 08"
  // Succès : set par la page parente après retour FedaPay
  succes?: boolean;
  reference?: string;
  echec?: boolean;
  attente?: boolean; // paiement pas encore validé par l'opérateur
  commencee?: boolean;
  enLigne?: boolean;
  seances?: { date: string; titre: string }[];
  cloture?: string;
  certificat?: boolean;
}

// Convertit un numéro local béninois ("01 40 80 91 08") en lien wa.me
function waLink(local?: string): string {
  const digits = (local ?? "01 95 03 50 99").replace(/\D/g, "");
  return `https://wa.me/229${digits}`;
}

// ─── Schéma Zod ───────────────────────────────────────────────────────────────
// max → transform(trim) → pipe(min) : garantit le rejet des espaces-only et le trim côté client
const t = (min: number, max: number, msg: string) =>
  z.string().max(max).transform((s) => s.trim()).pipe(z.string().min(min, msg));

const schema = z.object({
  prenom:    t(2, 80, "Indiquez votre prénom"),
  nom:       t(2, 80, "Indiquez votre nom"),
  email:     z.string().trim().email("Adresse e-mail invalide"),
  telephone: t(8, 30, "Indiquez votre numéro WhatsApp"),
  consent:   z.boolean().refine((v) => v === true, { message: "Cochez cette case pour continuer" }),
});

type FormData = z.infer<typeof schema>;

export default function FormationForm({ formation }: { formation: FormationProps }) {
  const [submitting, setSubmitting] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [selectedSession, setSelectedSession] = useState<FormationSession | null>(
    formation.sessions?.find((s) => !s.terminee) ?? formation.sessions?.[0] ?? null
  );
  const [typeInscription, setTypeInscription] = useState<"COMPLET" | "ACOMPTE">("COMPLET");

  // Valeurs effectives : session sélectionnée ou fallback sur les props
  const effectiveId     = selectedSession?.formationId     ?? formation.id;
  const effectivePrix   = selectedSession?.prixFCFA        ?? formation.prixFCFA;
  const effectiveDebut  = selectedSession?.dateDebut       ?? formation.dateDebut;
  const effectiveFin    = selectedSession?.dateFin         ?? formation.dateFin;
  const effectiveLieu   = selectedSession?.lieu            ?? formation.lieu;
  const effectivePlaces = selectedSession?.placesRestantes ?? formation.placesRestantes;
  const effectiveTerminee = selectedSession?.terminee ?? formation.terminee ?? false;

  const ACOMPTE = 15_000;
  const acomptePossible = effectivePrix > ACOMPTE;
  const montantAPayer  = typeInscription === "ACOMPTE" ? ACOMPTE : effectivePrix;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  // ── Page de succès ─────────────────────────────────────────────────────────
  if (formation.succes) {
    const etapes = formation.enLigne
      ? ["Ouvrez votre boîte e-mail, y compris les indésirables : la confirmation vous a été envoyée.", "Gardez le lien de la visioconférence, reçu par e-mail ou sur WhatsApp.", "Connectez-vous quelques minutes avant chaque séance."]
      : ["Vérifiez votre e-mail : votre billet vous a été envoyé.", "Gardez le billet, il sert de passe d'entrée.", "Le lieu exact est communiqué 3 jours avant la formation."];
    return (
      <div className="min-h-screen bg-paper">
        <section className="bg-primary pt-32 pb-14">
          <div className="container-custom max-w-2xl">
            <h1 className="font-syne font-black text-3xl sm:text-5xl text-white leading-tight">Inscription confirmée</h1>
            <p className="text-white/75 text-lg mt-3">Votre paiement a été reçu pour « {formation.titre} ».</p>
          </div>
        </section>
        <div className="container-custom max-w-2xl py-10 space-y-8">
          <p className="text-gray-700">Votre numéro : <strong className="font-mono text-lg text-primary">{formation.reference}</strong></p>
          <Seances formation={formation} />
          <div>
            <h2 className="font-syne font-bold text-xl text-primary mb-3">La suite</h2>
            <ol className="list-decimal pl-5 space-y-2 text-gray-700">{etapes.map((e) => <li key={e}>{e}</li>)}</ol>
          </div>
        </div>
      </div>
    );
  }

  // ── Formulaire ─────────────────────────────────────────────────────────────
  const onSubmit = async (data: FormData) => {
    if (process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY && !captchaToken) {
      toast.error("Veuillez compléter le captcha.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/formations/inscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, formationId: effectiveId, typeInscription, captchaToken }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erreur d'inscription");
      // Redirection vers la page de paiement FedaPay
      window.location.href = json.checkoutUrl;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erreur lors de l'inscription";
      toast.error(msg);
      setSubmitting(false);
    }
  };

  const inclus = [
    formation.seances?.length ? `${formation.seances.length} séance${formation.seances.length > 1 ? "s" : ""} en direct` : `${formation.dureeJours ?? 3} jours de formation`,
    formation.inclusText ?? "supports PDF, accès outils IA",
    ...(formation.certificat === false ? [] : ["certificat SHIFT UP"]),
  ].join(", ");

  return (
    <div className="min-h-screen bg-paper">
      <section className="bg-primary pt-28 pb-14 lg:pt-36 lg:pb-20">
        <div className="container-custom max-w-6xl grid lg:grid-cols-[minmax(0,1fr)_420px] gap-10 lg:gap-16 items-start">
          <div className="text-white lg:pt-6">
            <h1 className="font-syne font-black text-[2rem] sm:text-5xl leading-[1.1] text-balance">{formation.titre}</h1>
            {formation.description && <p className="text-white/75 text-lg leading-relaxed mt-5 max-w-xl">{formation.description}</p>}
            <ul className="mt-8 space-y-3 text-white">
              {formation.seances?.length
                ? formation.seances.map((x) => (
                    <li key={x.date} className="flex gap-3"><i className="fas fa-calendar-days text-su-ciel mt-1" aria-hidden /><span className="first-letter:uppercase">{x.date}</span></li>
                  ))
                : <li className="flex gap-3"><i className="fas fa-calendar-days text-su-ciel mt-1" aria-hidden />Du {effectiveDebut} au {effectiveFin}</li>}
              <li className="flex gap-3"><i className={`${formation.enLigne ? "fas fa-video" : "fas fa-location-dot"} text-su-ciel mt-1`} aria-hidden />{effectiveLieu}</li>
            </ul>
          </div>

          <div id="inscription" className="bg-white rounded-2xl shadow-lg p-5 sm:p-7">
            {(formation.attente || formation.echec) && (
              <p className="border border-gray-300 rounded-xl p-4 mb-5 text-sm text-gray-700 leading-relaxed" role="status">
                {formation.attente
                  ? <>Votre paiement est en cours de validation par l&apos;opérateur{formation.reference ? ` (réf. ${formation.reference})` : ""}. Ne payez pas une deuxième fois : la confirmation vous sera envoyée par e-mail dès qu&apos;il est validé.</>
                  : <>Le paiement n&apos;a pas abouti et votre place n&apos;est pas encore réservée. Vous pouvez recommencer ici.</>}
              </p>
            )}

            {effectiveTerminee ? (
              <div role="status">
                <h2 className="font-syne font-bold text-primary text-xl">Inscriptions closes</h2>
                <p className="text-gray-600 leading-relaxed mt-2 mb-5">
                  {formation.commencee === false ? "Les inscriptions à cette session sont terminées." : `Cette session a eu lieu du ${effectiveDebut} au ${effectiveFin}.`} Écrivez-nous pour être prévenu(e) de la prochaine.
                </p>
                <a href={waLink(formation.whatsapp)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-primary text-white font-semibold hover:bg-accent">
                  <i className="fab fa-whatsapp" aria-hidden /> Être prévenu(e) sur WhatsApp
                </a>
                <a href={`/contact?sujet=${encodeURIComponent("Prochaine session : " + formation.titre)}`} className="block text-center text-sm text-accent underline mt-4">Écrire par le formulaire de contact</a>
              </div>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
                <div>
                  <h2 className="font-syne font-bold text-primary text-xl">S&apos;inscrire</h2>
                  <p className="font-syne font-black text-3xl text-primary mt-1">{montantAPayer.toLocaleString("fr-FR")} FCFA</p>
                  {formation.cloture && <p className="text-sm text-gray-600 mt-1">Inscriptions jusqu&apos;au {formation.cloture}</p>}
                </div>

                {formation.sessions?.length ? <SessionPicker sessions={formation.sessions} selected={selectedSession} onSelect={setSelectedSession} /> : null}

                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Prénom" error={errors.prenom?.message}>
                    <input {...register("prenom")} autoComplete="given-name" className={inputCls(!!errors.prenom)} />
                  </Field>
                  <Field label="Nom" error={errors.nom?.message}>
                    <input {...register("nom")} autoComplete="family-name" className={inputCls(!!errors.nom)} />
                  </Field>
                </div>
                <Field label="Adresse e-mail" error={errors.email?.message} hint={formation.enLigne ? "Le lien de la visioconférence y sera envoyé." : "Votre billet y sera envoyé."}>
                  <input type="email" inputMode="email" autoComplete="email" {...register("email")} className={inputCls(!!errors.email)} />
                </Field>
                <Field label="Numéro WhatsApp" error={errors.telephone?.message}>
                  <input type="tel" inputMode="tel" autoComplete="tel" placeholder="01 XX XX XX XX" {...register("telephone")} className={inputCls(!!errors.telephone)} />
                </Field>

                {acomptePossible && (
                  <fieldset>
                    <legend className="text-sm font-semibold text-primary mb-2">Règlement</legend>
                    {([["COMPLET", `Payer en une fois : ${effectivePrix.toLocaleString("fr-FR")} FCFA`], ["ACOMPTE", `Réserver avec ${ACOMPTE.toLocaleString("fr-FR")} FCFA, non remboursables, et payer ${(effectivePrix - ACOMPTE).toLocaleString("fr-FR")} FCFA le premier jour`]] as const).map(([v, l]) => (
                      <label key={v} className="flex gap-3 py-1.5 text-sm text-gray-700 cursor-pointer">
                        <input type="radio" name="reglement" checked={typeInscription === v} onChange={() => setTypeInscription(v)} className="accent-accent mt-0.5" />{l}
                      </label>
                    ))}
                  </fieldset>
                )}

                <div>
                  <label className="flex items-start gap-3 cursor-pointer text-sm text-gray-700 leading-relaxed">
                    <input type="checkbox" {...register("consent")} aria-invalid={!!errors.consent} className="mt-1 w-4 h-4 accent-accent flex-shrink-0" />
                    <span>J&apos;accepte que SHIFT UP utilise ces informations pour gérer mon inscription. <a href="/confidentialite" target="_blank" className="text-accent underline">En savoir plus</a></span>
                  </label>
                  {errors.consent && <p role="alert" className="text-xs text-red-600 mt-1">{errors.consent.message}</p>}
                </div>

                <HCaptchaField onVerify={setCaptchaToken} onExpire={() => setCaptchaToken("")} />

                <button type="submit" disabled={submitting || effectivePlaces === 0} className="w-full min-h-[52px] rounded-xl bg-primary text-white font-syne font-bold text-lg hover:bg-accent transition-colors disabled:opacity-60 disabled:cursor-not-allowed">
                  {submitting ? "Ouverture du paiement…" : effectivePlaces === 0 ? "Formation complète" : `Payer ${montantAPayer.toLocaleString("fr-FR")} FCFA`}
                </button>
                <p className="text-xs text-gray-600 text-center leading-relaxed">Vous choisissez votre moyen de paiement à l&apos;étape suivante, sur FedaPay.</p>
              </form>
            )}
          </div>
        </div>
      </section>

      <div className="container-custom max-w-6xl py-14 grid lg:grid-cols-2 gap-12 lg:gap-16 items-start">
        <div className="space-y-10">
          {formation.about && <p className="text-gray-700 text-lg leading-relaxed">{formation.about}</p>}
          <Seances formation={formation} />
          <p className="text-gray-700">Le prix comprend : {inclus}.{formation.certificat === false && " Formation pratique, non certifiante."}</p>
        </div>
        <div className="space-y-10">
          {formation.heroImage && (
            <Image src={formation.heroImage} alt={`Formation ${formation.titre}`} width={560} height={420} className="w-full rounded-2xl object-cover" unoptimized />
          )}
          {formation.highlights?.length ? (
            <div>
              <h2 className="font-syne font-bold text-2xl text-primary mb-5">Ce que vous saurez faire</h2>
              <ul className="space-y-4">
                {formation.highlights.map((h) => (
                  <li key={h.text} className="flex items-center gap-4 text-gray-700">
                    <span className="w-10 h-10 rounded-xl bg-primary text-white flex items-center justify-center flex-shrink-0"><i className={h.icon} aria-hidden /></span>{h.text}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {formation.audience?.length ? (
            <div>
              <h2 className="font-syne font-bold text-2xl text-primary mb-3">Pour qui ?</h2>
              <p className="text-gray-700 leading-relaxed">{formation.audience.map((a, i) => (i && !/^[A-Z]{2}/.test(a) ? a.charAt(0).toLowerCase() + a.slice(1) : a)).join(", ")}.</p>
            </div>
          ) : null}
          <p className="text-gray-700">Une question ? <a href={waLink(formation.whatsapp)} target="_blank" rel="noopener noreferrer" className="text-accent font-semibold underline">Écrivez-nous sur WhatsApp</a></p>
        </div>
      </div>
    </div>
  );
}

// ─── Programme des séances ──────────────────────────────────────────────────

function Seances({ formation }: { formation: FormationProps }) {
  if (!formation.seances?.length) return null;
  return (
    <div>
      <h2 className="font-syne font-bold text-2xl text-primary mb-5">Le programme</h2>
      <ol className="space-y-5">
        {formation.seances.map((x, i) => (
          <li key={x.date} className="flex gap-4">
            <span className="w-10 h-10 rounded-xl bg-su-lavande text-primary font-bold flex items-center justify-center flex-shrink-0">{i + 1}</span>
            <span><strong className="block text-primary">{x.titre || `Séance ${i + 1}`}</strong><span className="block text-sm text-gray-600 mt-0.5 first-letter:uppercase">{x.date}</span></span>
          </li>
        ))}
      </ol>
      <p className="text-sm text-gray-600 mt-5">Heure du Bénin.</p>
    </div>
  );
}

// ─── Session picker ─────────────────────────────────────────────────────────

function SessionPicker({ sessions, selected, onSelect }: {
  sessions: FormationSession[];
  selected: FormationSession | null;
  onSelect: (s: FormationSession) => void;
}) {
  return (
    <div className="bg-white border border-gray-100 rounded-2xl p-5 mb-4 shadow-card">
      <p className="text-xs font-bold uppercase tracking-widest text-accent mb-3 flex items-center gap-2">
        <i className="fas fa-layer-group" /> Choisissez votre formule
      </p>
      <div className="grid sm:grid-cols-2 gap-3">
        {sessions.map((s) => {
          const active = selected?.formationId === s.formationId;
          return (
            <button
              key={s.formationId}
              type="button"
              onClick={() => onSelect(s)}
              disabled={s.terminee}
              className={`relative text-left border-2 rounded-xl p-4 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                active ? "border-accent bg-accent/5" : "border-gray-200 bg-gray-50 hover:border-accent/40"
              }`}
            >
              {s.terminee && (
                <span className="absolute -top-2.5 left-3 bg-gray-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide">Terminée</span>
              )}
              {!s.terminee && s.badge && (
                <span className="absolute -top-2.5 right-3 bg-accent text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide">
                  {s.badge}
                </span>
              )}
              <div className="flex items-center gap-2 mb-2">
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${active ? "bg-accent text-white" : "bg-gray-200 text-gray-500"}`}>
                  <i className={`${s.icon} text-xs`} />
                </span>
                <span className={`font-bold text-sm flex-1 ${active ? "text-accent" : "text-primary"}`}>{s.label}</span>
                {active && <i className="fas fa-circle-check text-accent text-sm" />}
              </div>
              <p className="text-xs text-gray-500 mb-0.5">
                <i className="fas fa-calendar-days mr-1.5 text-gray-400" />
                {s.dateDebut} → {s.dateFin}
              </p>
              <p className="text-xs text-gray-500 mb-2">
                <i className="fas fa-location-dot mr-1.5 text-gray-400" />
                {s.lieu}
              </p>
              <p className={`font-syne font-black text-xl ${active ? "text-accent" : "text-primary"}`}>
                {s.prixFCFA.toLocaleString("fr-FR")}
                <span className="text-sm font-normal text-gray-400 ml-1">FCFA</span>
              </p>
              {s.placesRestantes > 0 && s.placesRestantes <= 8 && (
                <p className="text-[11px] text-red-500 mt-1">
                  <i className="fas fa-fire mr-1" />
                  {s.placesRestantes} place{s.placesRestantes > 1 ? "s" : ""} restante{s.placesRestantes > 1 ? "s" : ""}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Composants UI ──────────────────────────────────────────────────────────

function Field({ label, children, error, required, hint }: {
  label: string; children: React.ReactNode; error?: string; required?: boolean; hint?: string;
}) {
  // Libellé relié au champ (accessibilité) : id ajouté au champ unique, sinon groupe nommé
  const id = useId();
  const champUnique = isValidElement(children) && typeof children.type === "string" && ["input", "select", "textarea"].includes(children.type);
  const champ = champUnique ? cloneElement(children as React.ReactElement<{ id?: string }>, { id }) : children;
  return (
    <div>
      {champUnique ? (
        <label htmlFor={id} className="block text-sm font-semibold text-primary mb-1">
          {label}{required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
      ) : (
        <p id={`${id}-l`} className="block text-sm font-semibold text-primary mb-1">
          {label}{required && <span className="text-red-500 ml-0.5">*</span>}
        </p>
      )}
      {hint && <p className="text-xs text-gray-500 mb-1.5">{hint}</p>}
      {champUnique ? champ : <div role="group" aria-labelledby={`${id}-l`}>{champ}</div>}
      {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}

const inputCls = (err: boolean) =>
  `w-full font-grotesk text-base text-primary bg-white border rounded-xl px-3.5 py-3 outline-none transition-all focus:bg-white focus:ring-2 ${
    err ? "border-red-300 focus:border-red-400 focus:ring-red-100" : "border-gray-300 focus:border-accent focus:ring-accent/10"
  }`;
