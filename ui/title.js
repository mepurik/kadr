import { action, api, el, grid, link, notice, poster, route } from "./view.js";
import { library, save } from "./library.js";
import { player } from "./player.js";

export async function showTitle(main, slug, signal, backTo, retry) {
  let details;
  try {
    details = await api("title/" + encodeURIComponent(slug), signal);
  } catch (error) {
    if (!signal.aborted) main.replaceChildren(notice(error.message, retry));
    return;
  }
  if (signal.aborted) return;

  const title = details.title;
  const recent = library("history").find(entry => entry.slug === title.slug);
  const playerPanel = player(details, siteLink, recent, signal);
  const jump = action(recent ? "Продолжить с серии " + recent.episode : "Смотреть", () => {
    const heading = playerPanel.querySelector("h2");
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start" });
  }, "button primary");
  const bookmark = action("", () => {
    const selected = bookmark.getAttribute("aria-pressed") === "true";
    try {
      save("saved", title, selected);
      mark(!selected);
    } catch {
      feedback.textContent = "Не удалось сохранить закладку.";
    }
  });
  const feedback = el("span", { role: "status" });
  function mark(selected) {
    bookmark.setAttribute("aria-pressed", String(selected));
    bookmark.textContent = selected ? "✓ В закладках" : "+ В закладки";
  }
  mark(library("saved").some(entry => entry.slug === title.slug));

  function siteLink() {
    const anchor = link("Открыть на YummyAnime ↗", "https://old.yummy-ani.me/catalog/item/" + encodeURIComponent(title.slug), "external");
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    return anchor;
  }

  const metadata = [title.kind, title.year, details.status, details.episode_count ? details.episode_count + " сер." : null,
    title.rating ? "★ " + title.rating.toFixed(1) : null].filter(Boolean).join(" · ");
  main.replaceChildren(
    link("‹ Назад", backTo, "back"),
    el("article", { class: "details" }, poster(title, false, false), el("div", {},
      el("p", { class: "muted" }, metadata),
      el("h1", {}, title.name),
      details.description ? el("p", { class: "description" }, details.description) : null,
      el("div", { class: "genres", "aria-label": "Жанры" }, ...details.genres.map(genre => link(genre.name, route("catalog", { genre: genre.slug }), "genre"))),
      el("div", { class: "actions" }, jump, bookmark, feedback))),
    playerPanel,
    details.related.length ? el("section", { class: "related" }, el("h2", {}, "Связанные тайтлы"), grid(details.related)) : null);
}
