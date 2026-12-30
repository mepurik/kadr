export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined && value !== false) {
      node.setAttribute(key, value === true ? "" : value);
    }
  }
  node.append(...children.filter(child => child !== null && child !== undefined));
  return node;
}

export function link(text, href, className = "button") {
  return el("a", { href, class: className }, text);
}

export function action(text, handle, className = "button") {
  const button = el("button", { type: "button", class: className }, text);
  button.addEventListener("click", handle);
  return button;
}

export function notice(text, retry) {
  return el("div", { class: "notice", role: "status" }, el("p", {}, text),
    retry ? action("Повторить", retry) : null);
}

export async function api(path, signal) {
  const response = await fetch("/api/" + path, { signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || "Не удалось получить данные.");
  return result;
}

export function route(name, values = {}) {
  const query = new URLSearchParams(Object.entries(values)
    .filter(([, value]) => value && value !== 1));
  return "#" + name + (query.size ? "?" + query : "");
}

export function titleRoute(title) {
  return route("title", { id: title.slug });
}

export function poster(title, showScore = false, lazy = true) {
  const score = showScore && !title.landscape && title.rating > 0
    ? el("span", { class: "score", "aria-label": "Оценка " + title.rating.toFixed(1) }, title.rating.toFixed(1))
    : null;
  const src = title.landscape && title.still || title.poster;
  const image = src ? el("img", { src, alt: "", loading: lazy ? "lazy" : "eager", decoding: "async" }) : null;
  if (image) image.addEventListener("error", () => {
    if (title.landscape && image.src === title.still && title.poster && title.poster !== title.still) image.src = title.poster;
    else if (title.fallback && title.fallback !== image.src) image.src = title.fallback;
    else image.remove();
  });
  const state = {released:"Вышел",ongoing:"Онгоинг",announcement:"Анонс"}[title.state];
  const info = !title.landscape && (title.synopsis || (title.tags || []).slice(0,4).join(" · "));
  const progress = title.duration > 0 && title.episode
    ? el("progress",{value:title.completed ? title.duration : title.position || 0,max:title.duration,
        "aria-label":"Прогресс серии"}) : null;
  return el("span", { class: "poster" }, image, score,
    showScore && info ? el("span",{class:"card-info"},el("span",{},info)) : null,
    showScore && !title.landscape && state ? el("span",{class:"state "+title.state},state) : null,
    title.landscape ? el("span",{class:"resume-play","aria-hidden":"true"},"▶") : null,
    title.rank ? el("span",{class:"rank"},String(title.rank)) : null,progress);
}

const titleLengthLimit = 64;
const titleSegments = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function cardTitle(name) {
  let count = 0;
  let end = 0;
  for (const { index } of titleSegments.segment(name)) {
    count += 1;
    if (count === titleLengthLimit) end = index;
    if (count > titleLengthLimit) return name.slice(0, end).trimEnd() + "…";
  }
  return name;
}

export function credit(title) {
  return title.source ? el("a",{class:"credit",href:title.source,target:"_blank",rel:"noopener noreferrer",title:"Открыть на Шикимори"},"Шикимори ↗") : null;
}

const titles = new WeakMap();
export function cardTitleData(card) {
  return titles.get(card);
}

export function updateArtwork(card, title) {
  const data = titles.get(card);
  if (!data) return;
  const changed = ["poster","still","synopsis","rating","state"].some(key => key in title && data[key] !== title[key]);
  Object.assign(data,title);
  const current = card.querySelector(".poster");
  if (changed ||
      current.querySelector("img")?.src !== (data.landscape && data.still || data.poster)) {
    current.replaceWith(poster(data,true));
  }
  if (data.source && !card.querySelector(".credit")) card.append(credit(data));
}

export function grid(entries) {
  const grid = el("div", { class: "grid" });
  for (const title of entries) {
    const name = cardTitle(title.name);
    const quick = el("button",{type:"button",class:"quick-save","aria-label":"В закладки"},"＋");
    const card = el("div",{class:title.landscape ? "card landscape" : "card"},
      el("a", {class:"tile", href:titleRoute(title)+(title.episode?"&play=1":""), "aria-label":title.name},
        poster(title,true),
        el("span",{class:"tile-name",title:title.name},name),
        el("span",{class:"tile-meta"},title.note || [title.kind,title.year].filter(Boolean).join(" · "))),
      quick,credit(title));
    titles.set(card,{...title});
    grid.append(card);
  }
  return grid;
}
