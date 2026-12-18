import { CONTROLS, GAME_KEYS, type InputLike } from './config/controls'

/** Clavier : état des touches (par `event.code`) + fronts montants consommés à chaque pas de simulation. */
export class Input implements InputLike {
  /** Désactivé en pause : on ne bloque plus les touches pour laisser les boutons fonctionner. */
  enabled = true
  private down = new Set<string>()
  private pressed = new Set<string>()
  /** Touche virtuelle tenue par chaque bouton de souris, et touches à relâcher à la fin du pas (un clic rapide compte quand même). */
  private mouseCodes = new Map<number, string>()
  private releaseLater = new Set<string>()
  /** Vrai dès qu'une vraie touche de construction du joueur 1 est pressée : la visée repasse au perso (lu et remis à faux par le jeu). */
  buildKeyUsed = false

  constructor() {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.reset)
  }

  isDown(code: string): boolean {
    return this.enabled && this.down.has(code)
  }

  wasPressed(code: string): boolean {
    return this.enabled && this.pressed.has(code)
  }

  /** À appeler après chaque pas de simulation. */
  endStep(): void {
    this.pressed.clear()
    for (const code of this.releaseLater) this.down.delete(code)
    this.releaseLater.clear()
  }

  /** Clic gauche = poser / réparer (maintenu : répète), droit = améliorer, milieu = détruire. Même effet que les touches du joueur 1. */
  mouseDown(button: number): void {
    if (!this.enabled) return
    const c = CONTROLS[0]
    const code = button === 0 ? c.place : button === 2 ? c.upgrade : button === 1 ? c.remove : null
    if (!code) return
    this.mouseCodes.set(button, code)
    this.releaseLater.delete(code)
    this.pressed.add(code)
    this.down.add(code)
  }

  /** Appui bref sur une touche (utilisé par les boutons de l'interface, qui passent ainsi par le même chemin que le clavier, y compris en ligne). */
  tap(code: string): void {
    if (!this.enabled) return
    this.pressed.add(code)
    this.down.add(code)
    this.releaseLater.add(code)
  }

  /** Ce bouton de souris est-il tenu ? */
  mouseHeld(button: number): boolean {
    return this.mouseCodes.has(button)
  }

  mouseUp(button: number): void {
    const code = this.mouseCodes.get(button)
    if (!code) return
    this.mouseCodes.delete(button)
    this.releaseLater.add(code)
  }

  reset = (): void => {
    this.down.clear()
    this.pressed.clear()
    this.mouseCodes.clear()
    this.releaseLater.clear()
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.reset)
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return
    if (GAME_KEYS.has(e.code)) e.preventDefault()
    const c = CONTROLS[0]
    if (e.code === c.place || e.code === c.upgrade || e.code === c.remove || e.code === c.target || e.code === c.repairAll) this.buildKeyUsed = true
    if (!e.repeat) this.pressed.add(e.code)
    this.down.add(e.code)
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code)
  }
}
