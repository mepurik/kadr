import { action, el, grid } from "./view.js";

function shelfArrow(label, direction, shift) {
  const button = action("", () => shift(direction), "arrow");
  button.title = label;
  button.setAttribute("aria-label", label);
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 16 16");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(icon.namespaceURI, "path");
  path.setAttribute("d", direction < 0 ? "M10.5 3 5.5 8 10.5 13" : "M5.5 3 10.5 8 5.5 13");
  icon.append(path);
  button.append(icon);
  return button;
}

export function shelf(name, titles) {
  if (!titles.length) return null;
  const row=grid(titles);
  row.classList.add("strip");
  const shift = (sign) => row.scrollBy({left:sign*row.clientWidth*.9,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  const left = shelfArrow("Назад", -1, shift);
  const right = shelfArrow("Вперёд", 1, shift);
  const update=()=>{
    left.disabled=row.scrollLeft<2;
    right.disabled=row.scrollLeft+row.clientWidth>=row.scrollWidth-2;
  };
  row.onscroll=update;
  const observer = new ResizeObserver(update);
  observer.observe(row);
  return el("section",{class:"shelf"},el("div",{class:"shelf-head"},el("h2",{},name),left,right),row);
}
