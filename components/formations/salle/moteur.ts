/** Ce que l'écran de la salle attend du moteur vidéo, quel que soit le service qui transporte l'image et le son. */

export type Personne = {
  id: string; nom: string; formateur: boolean; moi: boolean;
  micro: boolean; camera: boolean; main: boolean;
  video?: MediaStreamTrack; audio?: MediaStreamTrack; ecran?: MediaStreamTrack; sonEcran?: MediaStreamTrack;
};
export type Message = { id: string; de: string; duFormateur: boolean; moi: boolean; texte: string };
export type EtatSalle = {
  phase: "connexion" | "dedans" | "coupee";
  /** Pourquoi la connexion est coupée, en clair. */
  motif: string;
  personnes: Personne[];
  /** Identifiant de la personne qui parle. */
  parle: string | null;
  messages: Message[];
  /** Le formateur vient de donner la parole à cette personne. */
  invite: boolean;
  /** Micro ou caméra refusés par le navigateur. */
  avis: string;
};
export const ETAT_INITIAL: EtatSalle = { phase: "connexion", motif: "", personnes: [], parle: null, messages: [], invite: false, avis: "" };

export type Appareil = { id: string; nom: string; genre: "micro" | "camera" };

export interface Moteur {
  etat(): EtatSalle;
  abonner(suivre: () => void): () => void;
  micro(actif: boolean): void;
  camera(actif: boolean): void;
  partager(actif: boolean): void;
  main(levee: boolean): void;
  ecrire(texte: string): void;
  /** Réservé au formateur. */
  couperMicro(ids: string[]): void;
  donnerParole(id: string): void;
  retirer(id: string): void;
  effacerInvite(): void;
  appareils(): Promise<Appareil[]>;
  choisir(a: Appareil): void;
  quitter(): Promise<void>;
}
