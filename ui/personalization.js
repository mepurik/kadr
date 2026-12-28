import { action, el } from "./view.js";
import { miniBindingsPanel } from "./mini-bindings.js";
import { updatePanel } from "./updates.js";

const backgroundKey = "kadr:background";
const themeKey = "kadr:theme";
const gpuKey = "kadr:upscale";
const themes = [
  ["pine", "Хвойная", "Зелёные поверхности и светлые акценты"],
  ["red", "Чёрно-красная", "Чёрный фон и красные акценты"],
];

const presets = [
  ["off", "Выключен"], ["a", "Mode A (HQ)"], ["aa", "Mode A+A (HQ)"],
  ["b", "Mode B (HQ)"], ["bb", "Mode B+B (HQ)"], ["c", "Mode C (HQ)"], ["ca", "Mode C+A (HQ)"],
];

export function upscaleMode() {
  const mode = localStorage.getItem(gpuKey);
  return presets.some(([value]) => value === mode) ? mode : "off";
}

function chooseTheme(id) {
  document.documentElement.dataset.theme = id;
  localStorage.setItem(themeKey, id);
}

function applyBackground(mode) {
  document.documentElement.dataset.background = mode === "frames" ? "frames" : "static";
}

function backgroundPanel() {
  const options = el("div", { class: "theme-choices", role: "group", "aria-label": "Фон приложения" });
  for (const [mode, title, description] of [
    ["static", "Статичный", "Узор из фигур в цветах темы"],
    ["frames", "Кадры аниме", "Фон главной меняется вместе с баннером"],
  ]) {
    const button = action("", () => {
      localStorage.setItem(backgroundKey, mode);
      applyBackground(mode);
      for (const option of options.children) option.setAttribute("aria-pressed", String(option === button));
    }, "theme-choice");
    button.setAttribute("aria-pressed", String(document.documentElement.dataset.background === mode));
    button.append(el("span", { class: "background-sample " + mode, "aria-hidden": "true" }),
      el("strong", {}, title), el("span", { class: "muted" }, description));
    options.append(button);
  }
  return el("section", { class: "settings-block" }, el("h2", {}, "Фон приложения"), options);
}

export function startTheme() {
  applyBackground(localStorage.getItem(backgroundKey));
  const saved = localStorage.getItem(themeKey);
  if (themes.some(([id]) => id === saved)) {
    document.documentElement.dataset.theme = saved;
    return;
  }
  const dialog = el("dialog", { class: "theme-dialog", "aria-labelledby": "welcome-title" });
  dialog.addEventListener("cancel", event => event.preventDefault());
  dialog.append(el("h1", { id: "welcome-title" }, "Выберите тему"),
    el("p", { class: "muted" }, "Сменить тему можно в настройках."),
    themeChoices(id => { chooseTheme(id); dialog.close(); dialog.remove(); }));
  document.body.append(dialog);
  dialog.showModal();
}

function themeChoices(select) {
  const choices = el("div", { class: "theme-choices" });
  for (const [id, name, subtitle] of themes) {
    const button = action("", () => {
      select(id);
      for (const option of choices.querySelectorAll("button")) option.setAttribute("aria-pressed", String(option.dataset.themeOption === id));
    }, "theme-choice");
    button.dataset.themeOption = id;
    button.setAttribute("aria-pressed", String(localStorage.getItem(themeKey) === id));
    button.append(el("span", { class: "theme-sample", "aria-hidden": "true" }),
      el("strong", {}, name), el("span", { class: "muted" }, subtitle));
    choices.append(button);
  }
  return choices;
}

export function playerPreference(key, label) {
  const name = "kadr:player:" + key;
  const input = el("input", { type: "checkbox", checked: localStorage.getItem(name) === "true" });
  input.addEventListener("change", () => localStorage.setItem(name, String(input.checked)));
  return { input, label: el("label", { class: "setting-toggle" }, input, label) };
}

export function upscaleSelect(selected) {
  const preset = el("select", {}, ...presets.map(([value, name]) => el("option", { value }, name)));
  preset.value = upscaleMode();
  preset.addEventListener("change", () => {
    localStorage.setItem(gpuKey, preset.value);
    selected?.(preset.value);
  });
  return preset;
}

import { filterPanel } from "./filters.js";

export function showSettings(main, signal) {
  const skip = playerPreference("skips", "Автопропуск опенинга и эндинга");
  main.replaceChildren(
    el("div", { class: "section-head" }, el("h1", {}, "Настройки")),
    el("section", { class: "settings-block" }, el("h2", {}, "Тема"), themeChoices(chooseTheme)),
    backgroundPanel(),
    el("section", { class: "settings-block" }, el("h2", {}, "Воспроизведение"),
      skip.label, el("p", { class: "muted" }, "Работает в Kodik и CVH, если у серии есть таймкоды.")),
    filterPanel(),
    miniBindingsPanel(),
    updatePanel(signal),
    el("section", { class: "settings-block" }, el("h2", {}, "Улучшение изображения"),
      el("label", {}, "Anime4K", upscaleSelect()),
      el("p", { class: "muted" }, "Апскейлер использует WebGPU и доступен в плеере Kodik. Режимы A+A, B+B и C+A сильнее нагружают видеокарту.")));
}