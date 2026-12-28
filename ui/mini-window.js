import { action, el } from "./view.js";
import { bindingLabel, miniBindings } from "./mini-bindings.js";

const layoutKey = "kadr:mini:layout";
const root = document.documentElement;

window.addEventListener("kadr-mini-state", event => {
  const { mode, locked, layout } = event.detail;
  root.dataset.playerWindow = mode;
  root.classList.toggle("mini-locked", locked);
  if (layout) localStorage.setItem(layoutKey, JSON.stringify(layout));
});

export function windowMode() {
  return root.dataset.playerWindow ?? "normal";
}

export async function leavePlayerWindow() {
  if (windowMode() !== "normal") await miniCommand("normal");
}

export async function miniCommand(action, extra = {}) {
  const response = await fetch("/api/mini-player", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...extra }),
  });
  if (!response.ok) throw new Error("Не удалось переключить режим окна.");
}

function layout() {
  try { return JSON.parse(localStorage.getItem(layoutKey)); }
  catch { return null; }
}

export function miniWindowControls(shell, pause, report, signal) {
  async function send(action, extra) {
    try { await miniCommand(action, extra); }
    catch (error) { report(error.message); }
  }
  const enter = action("▣", async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    await send("enter", { bindings: miniBindings(), layout: layout() });
  }, "transport-icon mini-enter");
  enter.setAttribute("aria-label", "Открыть мини-плеер");
  enter.title = "Открыть мини-плеер";
  const drag = el("div", { class: "mini-drag" }, "Мини-плеер");
  drag.addEventListener("pointerdown", event => {
    if (event.button === 0) void send("drag");
  });
  const lock = action("Отключить мышь", () => send("controls"), "transport-icon mini-lock");
  const hint = el("span", { class: "mini-lock-hint", role: "status" });
  const fullscreen = action("⛶", () => send("fullscreen"), "transport-icon mini-expand");
  fullscreen.setAttribute("aria-label", "Вернуться в полноэкранный режим");
  const normal = action("×", () => send("normal"), "transport-icon mini-close");
  normal.setAttribute("aria-label", "Выйти из мини-плеера");
  const resize = el("span", { class: "mini-resize", "aria-hidden": "true" });
  resize.addEventListener("pointerdown", event => {
    if (event.button === 0) void send("resize");
  });
  const bar = el("div", { class: "mini-bar" }, drag, lock, hint, fullscreen, normal);

  function update(mode, locked) {
    const bindings = miniBindings();
    hint.textContent = locked ? bindingLabel(bindings.controls) + " — вернуть мышь" : "";
    lock.title = "Мышь · " + bindingLabel(bindings.controls);
    fullscreen.title = "Полный экран · " + bindingLabel(bindings.fullscreen);
    if (mode === "fullscreen") shell.focus({ preventScroll: true });
  }
  window.addEventListener("kadr-mini-state", event => update(event.detail.mode, event.detail.locked), { signal });
  window.addEventListener("kadr-mini-pause", pause, { signal });
  update(windowMode(), root.classList.contains("mini-locked"));
  return { bar, enter, resize, send };
}
