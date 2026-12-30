import { api, el, grid, link, notice, route, updateArtwork } from "./view.js";
import { library } from "./library.js";
import { leavePlayerWindow } from "./mini-window.js";
import { showTitle } from "./title.js";
import { setupSearch } from "./search.js";
import { startUpdates } from "./updates.js";
import { showWatch } from "./watch-room.js";
import { showSettings, startTheme } from "./personalization.js";

import { setupCinema } from "./cinema.js";
import { home, collection } from "./discovery.js";
import { enrich, refreshPosters, scheduleCards } from "./metadata.js";
import { filtered } from "./filters.js";

import { setupCardActions } from "./card-actions.js";

setupCinema();
setupCardActions();
const main = document.querySelector("#main");
const search = document.querySelector("#search");
let active;
let backTo = "#catalog";
let visibleBrowse;
let savedBrowse;
window.addEventListener("kadr-filter-change",()=>{savedBrowse=undefined;});

history.scrollRestoration = "manual";
setupSearch(search);

startTheme();
startUpdates();
window.addEventListener("hashchange", render);
window.addEventListener("kadr-library-change", render);
render();

async function render() {
  active?.abort();
  const controller = new AbortController();
  active = controller;
  const { signal } = controller;
  const hash = location.hash || "#home";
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
    if (previous?.hash === hash && name !== "home") {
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
      case "home":
        await home(main,signal);
        break;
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
        showLibrary(name, signal);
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
  const trail = (params.get("prev")||"").split(",").map(Number).filter(n=>Number.isInteger(n) && n>0 && n<page).slice(-80);
  const opts = new URLSearchParams({ ...values, page });
  const genres = searching ? [] : await api("genres",signal).catch(()=>[]);
  const id = genres.find(g=>g.slug===genre)?.id;
  let result;
  if (searching || (genre && !id)) {
    result = await api(path+"?"+opts,signal);
    await enrich(result.titles);
    result.titles = await filtered(result.titles,signal);
  } else {
    result = await collection("popular", signal, page, id);
  }
  if (signal.aborted) return;

  let endPage=page;
  while (!searching && (!genre || id) && result.next && result.titles.length<16 && endPage<Math.min(2000,page+3)) {
    const more=await collection("popular",signal,++endPage,id);
    if(signal.aborted)return;
    result.titles.push(...more.titles);
    result.next=more.next;
  }
  const filter = el("select", {}, el("option", { value: "" }, "Все жанры"),
    ...genres.map(genre => el("option", { value: genre.slug }, genre.name)));
  filter.value = genre;
  filter.addEventListener("change", () => { location.hash = route("catalog", { genre: filter.value }); });
  const genreName = genres.find(item => item.slug === genre)?.name;
  const heading = el("div", { class: "section-head" },
    el("h1", {}, searching ? "Результаты поиска" : genreName || "Каталог аниме"),
    genres.length ? el("label", {}, "Жанр", filter) : null);

  const pages = el("nav", { class: "pager", "aria-label": "Страницы" },
    page > 1 ? link("‹ Назад", route(path, { ...values, page: trail.at(-1) || page-1, prev:trail.slice(0,-1).join(",") })) : null,
    el("span", { "aria-current": "page" }, endPage===page ? "Страница " + page : "Страницы "+page+"–"+endPage),
    result.next ? link("Далее ›", route(path, { ...values, page: endPage + 1, prev:trail.length || endPage!==page ? [...trail,page].join(",") : "" })) : null);
  main.replaceChildren(heading,
    result.titles.length ? grid(result.titles) : notice(searching ? "Нет совпадений с учётом фильтров." : "На этой странице нет тайтлов с такими фильтрами."),
    page > 1 || result.next ? pages : el("div"));
  return true;
}

async function schedule(signal) {
  const entries = await api("schedule", signal);
  if (signal.aborted) return;
  await scheduleCards(entries.filter(e=>e.next_date>Date.now()/1000).sort((a,b)=>a.next_date-b.next_date).slice(0,50),signal);
  if(signal.aborted)return;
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
    dates.size ? el("div") : notice("Дат выхода пока нет."),
    ...Array.from(dates, ([date, titles]) => el("section", { class: "day" }, el("h2", {}, date), grid(titles))));
}

function showLibrary(name, signal) {
  const historyView = name === "history";
  const titles = library(name).map(title => ({
    ...title,
    note: historyView ? ["Серия " + title.episode, title.dubbing].filter(Boolean).join(" · ") : null,
  }));
  main.replaceChildren(el("div", { class: "section-head" }, el("h1", {}, historyView ? "История" : "Закладки")),
    titles.length ? grid(titles) : notice(historyView ? "Запущенные серии появятся здесь." : "Добавьте тайтл в закладки, чтобы вернуться к нему позже."));
  if (!titles.length) return;
  const cards = main.querySelector(".grid");
  const observer = new IntersectionObserver(changes => {
    const batch = [];
    for (const {target, isIntersecting} of changes) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      batch.push(target);
    }
    if (!batch.length) return;
    const entries = batch.map(card => titles[card.dataset.index]);
    void refreshPosters(entries, signal).then(() => {
      if (signal.aborted) return;
      batch.forEach((card, i) => updateArtwork(card, entries[i]));
    });
  }, {rootMargin:"200px"});
  signal.addEventListener("abort", () => observer.disconnect(), {once:true});
  Array.from(cards.children).forEach((card, i) => {
    card.dataset.index = i;
    observer.observe(card);
  });
}
