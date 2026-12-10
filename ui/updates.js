import { action, el } from "./view.js";

const preference = "kadr:automatic-updates";

function automatic() {
  return localStorage.getItem(preference) !== "false";
}

async function request(action, fields, signal) {
  const response = await fetch("/api/update", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
    signal,
  });
  if (!response.ok) throw new Error("Служба обновлений недоступна.");
  return response.json();
}

export function startUpdates() {
  void request("configure", { enabled: automatic() }).catch(() => {});
}

export function updatePanel(signal) {
  const version = el("p", { class: "muted" });
  const result = el("p", { class: "muted", role: "status" });
  const auto = el("input", { type: "checkbox", checked: automatic(), disabled: true });
  const check = action("Проверить и установить", () => void run("check"));
  check.disabled = true;
  let delay;

  function display(status) {
    version.textContent = "Текущая версия " + status.current;
    auto.disabled = !status.supported;
    check.disabled = !status.supported || status.state === "checking" || status.state === "installed";
    if (!status.supported) {
      result.textContent = "Автообновление доступно при запуске Kadr.exe.";
      return;
    }
    switch (status.state) {
      case "checking":
        result.textContent = "Проверяем обновления…";
        delay = setTimeout(() => void run("status"), 800);
        break;
      case "current":
        result.textContent = "Установлена последняя версия.";
        break;
      case "installed":
        result.textContent = "Версия " + status.version + " установлена. Перезапустите «Кадр».";
        break;
      case "failed":
        result.textContent = status.message;
        break;
      default:
        result.textContent = "";
    }
  }

  async function run(action, fields) {
    clearTimeout(delay);
    try {
      display(await request(action, fields, signal));
    } catch (error) {
      if (!signal.aborted) {
        result.textContent = error.message;
        check.disabled = false;
      }
    }
  }
  signal.addEventListener("abort", () => clearTimeout(delay), { once: true });
  auto.addEventListener("change", () => {
    localStorage.setItem(preference, String(auto.checked));
    void run("configure", { enabled: auto.checked });
  });

  void run("status");
  return el("section", { class: "settings-block" }, el("h2", {}, "Обновления"), version,
    el("label", { class: "setting-toggle" }, auto, "Проверять и устанавливать автоматически"),
    check, result);
}
