import { action, el } from "./view.js";

const storage = "kadr:mini:bindings";
const defaults = {
  fullscreen: { key: 27, taps: 2, interval: 500 },
  pause: { key: 32, taps: 3, interval: 400 },
  controls: { key: 119, taps: 1, interval: 500 },
};
const labels = {
  fullscreen: "Вернуться в полноэкранный режим",
  pause: "Поставить на паузу",
  controls: "Включить или выключить управление окном",
};
const keys = [
  [27, "Esc"], [32, "Пробел"],
  ...Array.from({ length: 12 }, (_, i) => [112 + i, "F" + (i + 1)]),
  ...Array.from({ length: 10 }, (_, i) => [48 + i, String(i)]),
  ...Array.from({ length: 26 }, (_, i) => [65 + i, String.fromCharCode(65 + i)]),
];

function valid(bindings) {
  const values = Object.keys(defaults).map(name => bindings?.[name]);
  return values.every(binding =>
    keys.some(([key]) => binding?.key === key)
    && Number.isInteger(binding.taps) && binding.taps >= 1 && binding.taps <= 4
    && Number.isInteger(binding.interval) && binding.interval >= 100 && binding.interval <= 1500
  ) && new Set(values.map(binding => binding.key)).size === values.length;
}

export function miniBindings() {
  try {
    const saved = JSON.parse(localStorage.getItem(storage));
    if (valid(saved)) return saved;
  } catch {
    // Use the built-in bindings if saved values are unavailable.
  }
  return defaults;
}

export function bindingLabel(binding) {
  const name = keys.find(([key]) => key === binding.key)?.[1];
  return binding.taps > 1 ? binding.taps + "×" + name : name;
}

export function miniBindingsPanel() {
  const form = el("form", { class: "mini-bindings" });
  const status = el("p", { class: "muted", role: "status" });
  const inputs = new Map();

  for (const [name, label] of Object.entries(labels)) {
    const key = el("select", {}, ...keys.map(([value, name]) => el("option", { value }, name)));
    const taps = el("select", {}, ...[1, 2, 3, 4].map(count => el("option", { value: count }, String(count))));
    const interval = el("input", { type: "number", min: 100, max: 1500, step: 10, required: true });
    taps.addEventListener("change", () => { interval.disabled = taps.value === "1"; });
    inputs.set(name, { key, taps, interval });
    form.append(el("fieldset", {},
      el("legend", {}, label),
      el("label", {}, "Клавиша", key),
      el("label", {}, "Нажатия", taps),
      el("label", {}, "Интервал, мс", interval)));
  }

  function show(bindings) {
    for (const [name, fields] of inputs) {
      for (const field of Object.keys(fields)) fields[field].value = String(bindings[name][field]);
      fields.interval.disabled = fields.taps.value === "1";
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const bindings = Object.fromEntries([...inputs].map(([name, { key, taps, interval }]) => [name, {
      key: Number(key.value), taps: Number(taps.value),
      interval: taps.value === "1" ? defaults[name].interval : interval.valueAsNumber,
    }]));
    if (!valid(bindings)) {
      status.textContent = "Выберите разные клавиши для трёх действий.";
      return;
    }
    localStorage.setItem(storage, JSON.stringify(bindings));
    status.textContent = "Бинды сохранены.";
  });

  show(miniBindings());
  form.append(
    el("div", { class: "actions" },
      el("button", { class: "button primary", type: "submit" }, "Сохранить бинды"),
      action("Сбросить", () => {
        localStorage.removeItem(storage);
        show(defaults);
        status.textContent = "Восстановлены стандартные бинды.";
      })),
    status);
  return el("section", { class: "settings-block" }, el("h2", {}, "Мини-плеер"), form);
}
