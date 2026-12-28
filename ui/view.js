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
  const score = showScore && title.rating > 0
    ? el("span", { class: "score", "aria-label": "Оценка " + title.rating.toFixed(1) }, title.rating.toFixed(1))
    : null;
  const image = title.poster ? el("img", { src: title.poster, alt: "", loading: lazy ? "lazy" : "eager", decoding: "async" }) : null;
  if (image) image.addEventListener("error", () => {
    if (title.fallback && title.fallback !== image.src) image.src = title.fallback;
    else image.remove();
  });
  return el("span", { class: "poster" }, image, score);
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

export function updateArtwork(card, title) {
  const current = card.querySelector(".poster");
  if (title.poster && current.querySelector("img")?.src !== title.poster) {
    current.replaceWith(poster(title, true));
  }
  if (title.source && !card.querySelector(".credit")) card.append(credit(title));
}

export function grid(entries) {
  return el("div", { class: "grid" }, ...entries.map(title => {
    const name = cardTitle(title.name);
    const shortened = name !== title.name;
    return el("div",{class:"card"},el("a", { class: "tile", href: titleRoute(title)+(title.episode?"&play=1":""), title: title.name },
      poster(title, true),
      title.duration && title.position ? el("progress",{value:title.position,max:title.duration}) : null,
      el("span", { class: "tile-name", "aria-hidden": shortened ? "true" : null }, name),
      shortened ? el("span", { class: "sr-only" }, title.name) : null,
      el("span", { class: "tile-meta" }, title.note || [title.kind, title.year].filter(Boolean).join(" · "))),credit(title));
  }));
}