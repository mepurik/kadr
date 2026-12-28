import { action, el, grid } from "./view.js";

export function shelf(name, titles) {
  if (!titles.length) return null;
  const row=grid(titles);
  row.classList.add("strip");
  const shift = (sign) => row.scrollBy({left:sign*row.clientWidth*.9,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  const left=action("‹",()=>shift(-1),"arrow");
  const right=action("›",()=>shift(1),"arrow");
  left.title="Назад";right.title="Вперёд";
  const update=()=>{
    left.disabled=row.scrollLeft<2;
    right.disabled=row.scrollLeft+row.clientWidth>=row.scrollWidth-2;
  };
  row.onscroll=update;
  const observer = new ResizeObserver(update);
  observer.observe(row);
  return el("section",{class:"shelf"},el("div",{class:"shelf-head"},el("h2",{},name),left,right),row);
}
