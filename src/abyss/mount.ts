import { startAbyss } from "./engine";

export function mountAbyss(host: HTMLElement): { destroy: () => void } {
  host.replaceChildren();
  const canvas = document.createElement("canvas");
  canvas.className = "abyss-canvas";
  const vignette = document.createElement("div");
  vignette.className = "abyss-vignette";
  host.append(canvas, vignette);
  const handle = startAbyss(canvas, host);
  return {
    destroy() {
      handle.destroy();
      host.replaceChildren();
    },
  };
}
