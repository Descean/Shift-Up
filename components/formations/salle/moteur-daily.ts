/** Moteur vidéo Daily. Avec lib/salle-video.ts, seul fichier du site qui connaît ce service. */
import type { DailyCall, DailyParticipant } from "@daily-co/daily-js";
import { ETAT_INITIAL, type EtatSalle, type Moteur, type Personne } from "./moteur";

const MOTIFS: Record<string, string> = {
  ejected: "Vous n'êtes plus dans la salle. Votre lien a été ouvert ailleurs, ou le formateur vous a retiré.",
  "exp-token": "La séance est terminée.",
  "exp-room": "La séance est terminée.",
  "meeting-full": "La salle est pleine.",
  "not-allowed": "Votre accès a expiré. Revenez à la page précédente et entrez de nouveau.",
};
const COUPURE = "La connexion à la salle a été coupée. Vérifiez votre connexion et entrez de nouveau.";
/** Messages échangés entre les navigateurs de la salle. */
type Signal = { t: "message"; texte: string } | { t: "parole" };

export async function entrerDaily({ url, jeton, formateur, prive }: {
  url: string; jeton: string; formateur: boolean;
  /** Vrai : un participant n'échange qu'avec le formateur. */
  prive: boolean;
}): Promise<Moteur> {
  const { default: Daily } = await import("@daily-co/daily-js");
  await Daily.getCallInstance()?.destroy();
  const appel: DailyCall = Daily.createCallObject({
    url, token: jeton, startVideoOff: !formateur, startAudioOff: !formateur,
    dailyConfig: { avoidEval: true },
    // Le formateur reçoit jusqu'à vingt petites images : la plus légère suffit
    ...(formateur ? { receiveSettings: { base: { video: { layer: 0 } } } } : {}),
  });

  let etat: EtatSalle = ETAT_INITIAL;
  const suiveurs = new Set<() => void>();
  const maj = (x: Partial<EtatSalle>) => { etat = { ...etat, ...x }; suiveurs.forEach((f) => f()); };

  const personne = (p: DailyParticipant): Personne => {
    const t = p.tracks, allume = (s: string) => s === "playable" || s === "loading" || s === "interrupted" || s === "sendable";
    return {
      id: p.session_id, nom: p.user_name || "Participant", formateur: p.owner, moi: p.local,
      micro: allume(t.audio.state), camera: allume(t.video.state), main: Boolean((p.userData as { main?: boolean } | undefined)?.main),
      video: t.video.state === "playable" ? t.video.persistentTrack : undefined,
      audio: t.audio.state === "playable" ? t.audio.persistentTrack : undefined,
      ecran: t.screenVideo.state === "playable" ? t.screenVideo.persistentTrack : undefined,
      sonEcran: t.screenAudio.state === "playable" ? t.screenAudio.persistentTrack : undefined,
    };
  };
  const relire = () => maj({ personnes: Object.values(appel.participants()).map(personne) });
  const envoyer = (s: Signal, a: string) => appel.sendAppMessage(s, a);
  const main = (levee: boolean) => { void appel.setUserData({ main: levee }).then(relire, () => undefined); };

  appel.on("joined-meeting", () => { maj({ phase: "dedans" }); relire(); });
  appel.on("participant-joined", relire);
  appel.on("participant-updated", relire);
  appel.on("participant-left", relire);
  appel.on("track-started", relire);
  appel.on("track-stopped", relire);
  appel.on("active-speaker-change", (e) => maj({ parle: e.activeSpeaker.peerId }));
  appel.on("camera-error", () => maj({ avis: "Votre navigateur bloque le micro ou la caméra. Autorisez-les pour ce site, puis réessayez." }));
  appel.on("error", (e) => maj({ phase: "coupee", motif: MOTIFS[e.error?.type ?? ""] ?? COUPURE }));
  appel.on("app-message", (e) => {
    const de = etat.personnes.find((p) => p.id === e.fromId), s = e.data as Partial<Signal> | null;
    if (!de || !s) return;
    if (s.t === "parole" && de.formateur) maj({ invite: true });
    if (s.t === "message" && typeof s.texte === "string" && (formateur || !prive || de.formateur)) {
      maj({ messages: [...etat.messages, { id: crypto.randomUUID(), de: de.nom, duFormateur: de.formateur, moi: false, texte: s.texte.slice(0, 1000) }] });
    }
  });

  void appel.join().catch(() => { if (etat.phase === "connexion") maj({ phase: "coupee", motif: COUPURE }); });

  return {
    etat: () => etat,
    abonner: (f) => { suiveurs.add(f); return () => { suiveurs.delete(f); }; },
    micro: (actif) => { appel.setLocalAudio(actif); if (actif) { maj({ invite: false, avis: "" }); if (!formateur) main(false); } },
    camera: (actif) => { appel.setLocalVideo(actif); maj({ avis: "" }); },
    partager: (actif) => { if (actif) appel.startScreenShare(); else appel.stopScreenShare(); },
    main,
    ecrire: (texte) => {
      const vers = formateur || !prive ? ["*"] : etat.personnes.filter((p) => p.formateur && !p.moi).map((p) => p.id);
      vers.forEach((a) => envoyer({ t: "message", texte }, a));
      const moi = etat.personnes.find((p) => p.moi);
      if (vers.length) maj({ messages: [...etat.messages, { id: crypto.randomUUID(), de: moi?.nom ?? "Vous", duFormateur: formateur, moi: true, texte }] });
    },
    couperMicro: (ids) => appel.updateParticipants(Object.fromEntries(ids.map((id) => [id, { setAudio: false }]))),
    donnerParole: (id) => envoyer({ t: "parole" }, id),
    retirer: (id) => appel.updateParticipant(id, { eject: true }),
    effacerInvite: () => maj({ invite: false }),
    appareils: async () => (await appel.enumerateDevices()).devices
      .filter((d) => d.deviceId && (d.kind === "audioinput" || d.kind === "videoinput"))
      .map((d, i) => ({ id: d.deviceId, nom: d.label || `Appareil ${i + 1}`, genre: d.kind === "audioinput" ? "micro" as const : "camera" as const })),
    choisir: (a) => { void appel.setInputDevicesAsync(a.genre === "micro" ? { audioDeviceId: a.id } : { videoDeviceId: a.id }); },
    quitter: () => appel.destroy(),
  };
}
