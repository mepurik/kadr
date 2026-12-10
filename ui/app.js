import { api, el, grid, link, notice, route, titleRoute } from "./view.js";
import { library } from "./library.js";
import { leavePlayerWindow } from "./mini-window.js";
import { showTitle } from "./title.js";
import { setupSearch } from "./search.js";
import { startUpdates } from "./updates.js";
import { showWatch } from "./watch-room.js";
import { showSettings, startTheme } from "./personalization.js";

const main = document.querySelector("#main");
const search = document.querySelector("#search");
let active;
let backTo = "#catalog";
let visibleBrowse;
let savedBrowse;

history.scrollRestoration = "manual";
setupSearch(search);

startTheme();
startUpdates();
window.addEventListener("hashchange", render);
render();

async function render() {
  active?.abort();
  const controller = new AbortController();
  active = controller;
  const { signal } = controller;
  const hash = location.hash || "#catalog";
  const [name, rawQuery] = hash.slice(1).split("?");
  if (name !== "title") void leavePlayerWindow().catch(() => {});
  const params = new URLSearchParams(rawQuery);
  const page = Math.max(1, Math.min(2000, Number.parseInt(params.get("page"), 10) || 1));
  for (const nav of document.querySelectorAll("[data-nav]")) {
    if (nav.dataset.nav === name) nav.setAttribute("aria-current", "page");
    else nav.removeAttribute("aria-current");
  }
  if (name === "title" && visibleBrowse) {
    savedBrowse = { hash: visibleBrowse, nodes: [...main.childNodes], top: window.scrollY };
  }
  visibleBrowse = undefined;
  if (name !== "title") {
    backTo = hash;
    const previous = savedBrowse;
    savedBrowse = undefined;
    if (previous?.hash === hash) {
      main.replaceChildren(...previous.nodes);
      main.setAttribute("aria-busy", "false");
      main.focus({ preventScroll: true });
      window.scrollTo(0, previous.top);
      visibleBrowse = hash;
      return;
    }
  }
  if (name === "search") search.elements.q.value = params.get("q") || "";

  main.setAttribute("aria-busy", "true");
  main.replaceChildren(notice("Загружаем…"));
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });

  try {
    switch (name) {
      case "title":
        await showTitle(main, params.get("id") || "", signal, backTo, render);
        break;
      case "watch":
        await showWatch(main, signal);
        break;
      case "settings":
        showSettings(main, signal);
        break;
      case "schedule":
        await schedule(signal);
        break;
      case "saved":
      case "history":
        showLibrary(name);
        break;
      default:
        if (await browse(name, params, page, signal)) visibleBrowse = hash;
    }
  } catch (error) {
    if (!signal.aborted) main.replaceChildren(notice(error.message, render));
  } finally {
    if (!signal.aborted) main.setAttribute("aria-busy", "false");
  }
}

async function browse(name, params, page, signal) {
  const searching = name === "search";
  const q = params.get("q")?.trim() || "";
  const genre = params.get("genre") || "";
  const values = searching ? { q } : { genre };
  const path = searching ? "search" : "catalog";
  const opts = new URLSearchParams({ ...values, page });
  const resultPromise = api(path + "?" + opts, signal);
  const genrePromise = searching ? Promise.resolve([]) : api("genres", signal).catch(() => []);
  const [result, genres] = await Promise.all([resultPromise, genrePromise]);
  if (signal.aborted) return;

  const filter = el("select", {}, el("option", { value: "" }, "Все жанры"),
    ...genres.map(genre => el("option", { value: genre.slug }, genre.name)));
  filter.value = genre;
  filter.addEventListener("change", () => { location.hash = route("catalog", { genre: filter.value }); });
  const genreName = genres.find(item => item.slug === genre)?.name;
  const heading = el("div", { class: "section-head" },
    el("h1", {}, searching ? "Результаты поиска" : genreName || "Каталог аниме"),
    genres.length ? el("label", {}, "Жанр", filter) : null);

  const pages = el("nav", { class: "pager", "aria-label": "Страницы" },
    page > 1 ? link("‹ Назад", route(path, { ...values, page: page - 1 })) : null,
    el("span", { "aria-current": "page" }, "Страница " + page),
    result.next ? link("Далее ›", route(path, { ...values, page: page + 1 })) : null);
  const featured = el("div");
  main.replaceChildren(featured, heading,
    result.titles.length ? grid(result.titles) : notice(searching ? "По запросу «" + q + "» ничего не найдено." : "На этой странице пока нет тайтлов."),
    page > 1 || result.next ? pages : null);
  if (!searching && !genre && page === 1) feature(featured, signal);
  return true;
}

async function feature(target, signal) {
  try {
    const schedule = await api("schedule", signal);
    const entry = schedule.find(item => item.aired >= 3 && item.next_date > Date.now() / 1000 && item.title.poster);
    if (!entry || signal.aborted) return;
    const details = await api("title/" + encodeURIComponent(entry.title.slug), signal).catch(() => null);
    if (signal.aborted) return;
    const art = el("img", { class: "feature-art", src: details?.background || entry.title.poster, alt: "" });
    art.addEventListener("error", () => {
      if (art.getAttribute("src") !== entry.title.poster) art.src = entry.title.poster;
      else art.remove();
    });
    const text = details?.description || "";
    const synopsis = text.length > 174 ? text.slice(0, 171).replace(/\s+\S*$/, "") + "…" : text;
    target.replaceChildren(el("section", { class: "feature", "aria-labelledby": "feature-title" }, art,
      el("div", { class: "feature-copy" },
        el("span", { class: "feature-tag" }, "Сейчас выходит"),
        el("h2", { id: "feature-title" }, entry.title.name),
        synopsis ? el("p", {}, synopsis) : null,
        link("Открыть тайтл", titleRoute(entry.title), "button primary"))));
  } catch {
    // The catalog remains usable when the optional schedule is unavailable.
  }
}

async function schedule(signal) {
  const entries = await api("schedule", signal);
  if (signal.aborted) return;
  const dates = new Map();
  const format = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", weekday: "long" });
  entries.filter(item => item.next_date)
    .sort((a, b) => a.next_date - b.next_date)
    .forEach(item => {
      const key = format.format(new Date(item.next_date * 1000));
      if (!dates.has(key)) dates.set(key, []);
      dates.get(key).push({
        ...item.title,
        note: item.aired !== null ? "Вышло серий · " + item.aired : null,
      });
    });
  main.replaceChildren(el("div", { class: "section-head" }, el("h1", {}, "Расписание")),
    dates.size ? null : notice("Дат выхода пока нет."),
    ...Array.from(dates, ([date, titles]) => el("section", { class: "day" }, el("h2", {}, date), grid(titles))));
}

function showLibrary(name) {
  const historyView = name === "history";
  const titles = library(name).map(title => ({
    ...title,
    note: historyView ? ["Серия " + title.episode, title.dubbing].filter(Boolean).join(" · ") : null,
  }));
  main.replaceChildren(el("div", { class: "section-head" }, el("h1", {}, historyView ? "История" : "Закладки")),
    titles.length ? grid(titles) : notice(historyView ? "Запущенные серии появятся здесь." : "Добавьте тайтл в закладки, чтобы вернуться к нему позже."));
}
