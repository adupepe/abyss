export type Hud = {
  setDepth: (depth: number, lifting: boolean) => void;
  setCharge: (amount: number) => void;
  setCharging: (on: boolean) => void;
  setHint: (text: string | null) => void;
  setMuted: (muted: boolean) => void;
  setReplayVisible: (visible: boolean) => void;
  setSteppers: (visible: boolean) => void;
  flashReturn: () => void;
  destroy: () => void;
};

export type HudHandlers = {
  onSonarDown: () => void;
  onSonarUp: () => void;
  onToggleMute: () => void;
  onReplay: () => void;
  onStep: (direction: -1 | 1) => void;
};

const TICKS = [0, 180, 640, 1100];
const SPAN = 1160;

export function createHud(host: HTMLElement, handlers: HudHandlers): Hud {
  const root = document.createElement("div");
  root.className = "abyss-hud";
  root.innerHTML = `
    <div class="depth-block">
      <span class="depth-kicker">Głęb.</span>
      <span class="depth-value" data-depth>0042 m</span>
    </div>
    <div class="ruler" aria-hidden="true">
      <div class="ruler-line"></div>
      <div class="ruler-mark"></div>
      <div class="ruler-return"></div>
    </div>
    <div class="reticle" aria-hidden="true">
      <span class="reticle-gather"></span>
      <span class="reticle-ring"></span>
      <span class="reticle-dot"></span>
    </div>
    <p class="hint">Przytrzymaj, żeby wysłać impuls</p>
    <button type="button" class="instrument sonar-btn">Impuls</button>
    <button type="button" class="instrument sound-btn" aria-pressed="false">Dźwięk</button>
    <button type="button" class="replay-btn is-hidden">Powtórz ostatni impuls</button>
    <div class="steppers is-hidden">
      <button type="button" data-step="-1">Wyżej</button>
      <button type="button" data-step="1">Niżej</button>
    </div>
  `;
  host.append(root);

  const depthEl = root.querySelector<HTMLElement>("[data-depth]");
  const mark = root.querySelector<HTMLElement>(".ruler-mark");
  const ruler = root.querySelector<HTMLElement>(".ruler");
  const ret = root.querySelector<HTMLElement>(".ruler-return");
  const reticle = root.querySelector<HTMLElement>(".reticle");
  const hint = root.querySelector<HTMLElement>(".hint");
  const sonar = root.querySelector<HTMLButtonElement>(".sonar-btn");
  const sound = root.querySelector<HTMLButtonElement>(".sound-btn");
  const replay = root.querySelector<HTMLButtonElement>(".replay-btn");
  const steppers = root.querySelector<HTMLElement>(".steppers");

  if (ruler) {
    for (const tick of TICKS) {
      const el = document.createElement("div");
      el.className = "ruler-tick";
      el.style.top = `${(tick / SPAN) * 100}%`;
      const label = document.createElement("span");
      label.textContent = String(tick);
      el.append(label);
      ruler.append(el);
    }
    const blip = root.querySelector<HTMLElement>(".ruler-return");
    if (blip) blip.style.top = `${(1100 / SPAN) * 100}%`;
  }

  sonar?.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    sonar.setPointerCapture(event.pointerId);
    handlers.onSonarDown();
  });
  sonar?.addEventListener("pointerup", () => handlers.onSonarUp());
  sonar?.addEventListener("pointercancel", () => handlers.onSonarUp());
  sonar?.addEventListener("contextmenu", (event) => event.preventDefault());
  sound?.addEventListener("click", () => handlers.onToggleMute());
  replay?.addEventListener("click", () => handlers.onReplay());
  steppers?.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const dir = Number(target.dataset.step);
    if (dir === -1 || dir === 1) handlers.onStep(dir);
  });

  return {
    setDepth(depth, lifting) {
      if (depthEl) {
        const n = Math.max(0, Math.round(depth));
        depthEl.textContent = `${String(n).padStart(4, "0")} m`;
        depthEl.classList.toggle("is-lift", lifting);
      }
      if (mark) mark.style.top = `${Math.min(1, Math.max(0, depth / SPAN)) * 100}%`;
    },
    setCharge(amount) {
      const value = String(Math.min(1, Math.max(0, amount)));
      sonar?.style.setProperty("--charge", value);
      reticle?.style.setProperty("--charge", value);
    },
    setCharging(on) {
      reticle?.classList.toggle("is-charge", on);
    },
    setHint(text) {
      if (!hint) return;
      if (!text) {
        hint.classList.add("is-hidden");
        return;
      }
      hint.textContent = text;
      hint.classList.remove("is-hidden");
    },
    setMuted(muted) {
      sound?.classList.toggle("is-muted", muted);
      sound?.setAttribute("aria-pressed", muted ? "true" : "false");
      if (sound) sound.setAttribute("aria-label", muted ? "Włącz dźwięk" : "Wycisz");
    },
    setReplayVisible(visible) {
      replay?.classList.toggle("is-hidden", !visible);
      if (visible) hint?.classList.add("is-hidden");
    },
    setSteppers(visible) {
      steppers?.classList.toggle("is-hidden", !visible);
    },
    flashReturn() {
      ret?.classList.remove("is-on");
      reticle?.classList.add("is-amber");
      void ret?.offsetWidth;
      ret?.classList.add("is-on");
      window.setTimeout(() => reticle?.classList.remove("is-amber"), 1400);
    },
    destroy() {
      root.remove();
    },
  };
}
