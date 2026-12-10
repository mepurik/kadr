import { action, el, link, notice, route } from "./view.js";

let room = { role: "idle" };
let polling = false;
let busy = false;
let pending;
let publishing = false;
let followedSlug;
const events = new EventTarget();

export function watchState() {
  return room;
}

export function watchChanges(listener, signal) {
  events.addEventListener("change", listener, { signal });
}

export function publishWatch(state) {
  if (room.role !== "host" || room.disconnected) return;
  pending = { state };
  if (!publishing) flush();
}

async function flush() {
  publishing = true;
  try {
    while (pending && room.role === "host" && !room.disconnected) {
      const current = pending;
      pending = undefined;
      try { await request("publish", current); } catch { break; }
    }
  } finally {
    publishing = false;
  }
}

async function request(actionName, data = {}) {
  const response = await fetch("/api/watch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: actionName, ...data }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || "Не удалось связаться с комнатой.");
  return result;
}

function apply(status) {
  room = status;
  const nav = document.querySelector('[data-nav="watch"]');
  nav.dataset.connected = String(room.role !== "idle" && !room.disconnected);
  events.dispatchEvent(new Event("change"));
  if (room.role !== "guest" || room.disconnected || !room.playback) {
    followedSlug = undefined;
  } else if (followedSlug !== room.playback.slug) {
    followedSlug = room.playback.slug;
    location.hash = route("title", { id: followedSlug });
  }
}

function poll() {
  if (polling) return;
  polling = true;
  async function check() {
    if (busy) {
      setTimeout(check, 700);
      return;
    }
    if (room.role === "idle" || room.disconnected) {
      polling = false;
      return;
    }
    try {
      const status = await request("status");
      if (!busy) apply(status);
    } catch {
      if (!busy) apply({ ...room, disconnected: true, playback: null });
    }
    setTimeout(check, 700);
  }
  setTimeout(check, 400);
}

function field(title, attrs) {
  const input = el("input", attrs);
  return { input, label: el("label", {}, title, input) };
}

export async function showWatch(main, signal) {
  const contents = el("div", { class: "room-content" }, notice("Проверяем комнату…"));
  main.replaceChildren(el("div", { class: "section-head" }, el("h1", {}, "Совместный просмотр")), contents);
  try {
    apply(await request("status"));
    if (signal.aborted) return;
    draw();
    watchChanges(() => {
      const status = contents.querySelector(".room-live");
      if (status && room.role !== "idle") updateStatus(status);
    }, signal);
    if (room.role !== "idle") poll();
  } catch (error) {
    if (!signal.aborted) contents.replaceChildren(notice(error.message, () => showWatch(main, signal)));
  }

  function draw() {
    if (signal.aborted) return;
    contents.replaceChildren(room.role === "idle" ? forms(room.address) : connected());
  }

  function forms(address) {
    const ip = field("IPv4 ведущего", { name: "address", required: true, value: address, placeholder: "192.168.1.25", inputmode: "decimal" });
    const pass = field("Пароль комнаты", { name: "password", type: "password", minlength: 6, maxlength: 128, required: true, autocomplete: "new-password" });
    const code = field("Код комнаты", { name: "code", minlength: 10, maxlength: 10, required: true, autocomplete: "off", autocapitalize: "characters", spellcheck: "false" });
    const joinPass = field("Пароль комнаты", { name: "password", type: "password", minlength: 6, maxlength: 128, required: true, autocomplete: "off" });
    return el("div", { class: "room-grid" },
      roomForm("Создать комнату", "Создать комнату", "host", [ip, pass],
        "В локальной сети подойдёт адрес этого ПК. Для подключения через интернет введите публичный IPv4 и перенаправьте TCP-порт 41786 на этот ПК."),
      roomForm("Войти в комнату", "Подключиться", "join", [code, joinPass],
        "Попросите у ведущего код из 10 символов и пароль."));
  }

  function roomForm(title, text, command, fields, hint) {
    const submit = el("button", { class: "button primary", type: "submit" }, text);
    const feedback = el("p", { role: "status", class: "room-feedback" });
    const form = el("form", { class: "room-card" }, el("h2", {}, title),
      ...fields.map(field => field.label), el("p", { class: "muted" }, hint), submit, feedback);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (busy) return;
      feedback.textContent = "Подключаемся…";
      submit.disabled = true;
      busy = true;
      try {
        apply(await request(command, Object.fromEntries(new FormData(form))));
        draw();
        poll();
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        submit.disabled = false;
        busy = false;
      }
    });
    return form;
  }

  function connected() {
    const feedback = el("p", { role: "status", class: "room-feedback" });
    const indicator = el("p", { class: "room-live", role: "status" });
    updateStatus(indicator);
    const leave = action(room.role === "host" ? "Закрыть комнату" : "Выйти", async () => {
      if (busy) return;
      busy = true;
      leave.disabled = true;
      try {
        pending = undefined;
        apply(await request("leave"));
        apply(await request("status"));
        draw();
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        leave.disabled = false;
        busy = false;
      }
    });
    const code = room.role === "host" ? el("div", { class: "actions" },
      el("code", { class: "invite-code" }, room.code),
      action("Скопировать код", async () => {
        try {
          await navigator.clipboard.writeText(room.code);
          feedback.textContent = "Код скопирован.";
        } catch { feedback.textContent = "Выделите и скопируйте код вручную."; }
      })) : null;
    const go = room.role === "host" ? link("Выбрать тайтл", "#catalog", "button primary")
      : room.playback ? link("Открыть серию", route("title", { id: room.playback.slug }), "button primary") : null;
    return el("section", { class: "room-card room-active" },
      el("h2", {}, room.role === "host" ? "Ваша комната" : "Вы в комнате"),
      code, indicator, el("div", { class: "actions" }, go, leave), feedback,
      room.role === "host" ? el("p", { class: "muted" }, "Передайте гостям код и пароль. Запустите серию через Kodik, чтобы начать совместный просмотр.") : null);
  }
}

function updateStatus(node) {
  const message = room.disconnected ? "Связь с комнатой прервалась."
    : room.role === "host" ? "Гостей в комнате: " + room.guests
      : room.playback ? "Управление воспроизведением у ведущего." : "Ждём, пока ведущий выберет серию.";
  if (node.textContent !== message) node.textContent = message;
}
