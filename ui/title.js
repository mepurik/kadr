import { action, api, credit, el, link, notice, poster, route } from "./view.js";
import { library, save } from "./library.js";
import { backdrop, detailsFor } from "./metadata.js";
import { collection } from "./discovery.js";
import { shelf } from "./shelf.js";
import { player } from "./player.js";

export async function showTitle(main, slug, signal, backTo, retry) {
  let details;
  try {
    details = await detailsFor(slug, signal);
  } catch (error) {
    if (!signal.aborted) main.replaceChildren(notice(error.message, retry));
    return;
  }
  if (signal.aborted) return;

  const title = details.title;
  details.background = backdrop(slug, details.frames, details.background);
  const recent = library("history").find(entry => entry.slug === title.slug);
  const playerPanel = player(details, siteLink, recent, signal);
  const jump = action(recent ? "Продолжить с серии " + (recent.completed && recent.following || recent.episode) : "Смотреть", () => {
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

  const hidden = action("", () => {
    save("hidden", title, hidden.getAttribute("aria-pressed") === "true");
    window.dispatchEvent(new Event("kadr-filter-change"));
    updateHidden();
  });
  function updateHidden() {
    const active = library("hidden").some(t => t.slug === title.slug);
    hidden.textContent = active ? "Вернуть в каталог" : "Скрыть из каталога";
    hidden.setAttribute("aria-pressed",String(active));
  }
  updateHidden();
  const seasons=details.related.filter(t=>t.kind==="Сериал");
  const season=el("select",{"aria-label":"Сезон"},... [title,...seasons].map(t=>el("option",{value:t.slug},t.name)));
  season.onchange=()=>{location.hash=route("title",{id:season.value});};
  const similar=el("div");
  const cast=el("div");
  const metadata = [title.kind, title.year, details.status, details.episode_count ? details.episode_count + " сер." : null,
    title.rating ? "★ " + title.rating.toFixed(1) : null].filter(Boolean).join(" · ");
  main.replaceChildren(
    link("‹ Назад", backTo, "back"),
    el("article", { class: "details film" }, details.background ? el("img",{class:"still",src:details.background,alt:""}) : null, poster(title, false, false), el("div", {},
      el("p", { class: "muted" }, metadata),
      el("h1", {}, title.name),
      details.description ? el("p", { class: "description" }, details.description) : null,
      el("div", { class: "genres", "aria-label": "Жанры" }, ...details.genres.map(genre => link(genre.name, route("catalog", { genre: genre.slug }), "genre"))),
      el("div", { class: "actions" }, jump, bookmark, hidden, feedback, credit(title)))),
    seasons.length ? el("label",{class:"seasons"},"Сезон или связанный сериал",season) : el("div"),
    playerPanel, cast, shelf("Связанные тайтлы",details.related) || el("div"),similar);
  const description=main.querySelector(".description");
  if(description){
    const expand=action("Показать полностью",()=>{
      expand.textContent=description.classList.toggle("expanded")?"Свернуть":"Показать полностью";
    },"expand");
    if(description.scrollHeight>description.clientHeight)description.after(expand);
  }
  if (new URLSearchParams(location.hash.split("?")[1]).has("play")) jump.click();
  if(title.shiki && title.source) void showCast(title,cast,signal);
  const genre=details.genres.find(g=>g.id && !['Не японское','Китайское 3D'].includes(g.name));
  if(genre){
    const result=await collection("popular",signal,1,genre.id).catch(()=>null);
    if(signal.aborted||!result)return;
    const skip=new Set([slug,...details.related.map(t=>t.slug)]);
    const weight=t=>t.tags.filter(tag=>title.tags.includes(tag)).length;
    const rows=result.titles.filter(t=>!skip.has(t.slug)).sort((a,b)=>weight(b)-weight(a));
    const section=shelf("Похожие аниме",rows.slice(0,12));
    if(section)similar.append(section);
  }
}

async function showCast(title,target,signal) {
  const [anime]=await api("shiki?cast=1&ids="+title.shiki,signal).catch(()=>[]);
  if(signal.aborted || Number(anime?.id)!==title.shiki)return;
  const roles=(anime.characterRoles || []).filter(r=>r.rolesEn.includes("Main") && r.character).slice(0,12);
  if(!roles.length)return;
  target.append(el("section",{class:"shelf"},el("h2",{},"Главные герои"),
    el("div",{class:"cast"},...roles.map(({character:c})=>el("div",{},
      c.poster?.originalUrl ? el("img",{src:c.poster.originalUrl,alt:"",loading:"lazy"}) : null,
      c.russian || c.name))),credit(title)));
}
