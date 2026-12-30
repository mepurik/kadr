import { action, api, cardTitleData, el, link, titleRoute } from "./view.js";
import { library, save } from "./library.js";

function has(kind, title) {
  return library(kind).some(item => item.slug === title.slug);
}

function mark(card, active) {
  const button = card.querySelector(".quick-save");
  button.setAttribute("aria-pressed", String(active));
  button.title = active ? "Убрать из закладок" : "В закладки";
  button.setAttribute("aria-label",button.title + " · " + cardTitleData(card).name);
  button.textContent = active ? "✓" : "＋";
}

function bookmark(title) {
  const selected = has("saved",title);
  const item = {...title};
  for (const key of ["rank","note","landscape","episode","position","duration","completed","following","provider","dubbing"]) delete item[key];
  save("saved", item, selected);
  for (const card of document.querySelectorAll(".grid .card")) {
    if (cardTitleData(card)?.slug === title.slug) mark(card,!selected);
  }
  if (location.hash === "#saved" && selected) window.dispatchEvent(new Event("kadr-library-change"));
}

function menu(card, x, y) {
  const title = cardTitleData(card);
  const dialog = el("dialog",{class:"card-menu","aria-label":title.name});
  const hidden = has("hidden",title);
  const run = (label,fn) => action(label,()=>{ dialog.close(); fn(); });
  dialog.append(el("strong",{},title.name),
    link("Открыть тайтл",titleRoute(title)),
    run(has("saved",title) ? "Убрать из закладок" : "В закладки",()=>bookmark(title)),
    run(hidden ? "Вернуть в каталог" : "Скрыть из каталога",()=>{
      save("hidden",{slug:title.slug,name:title.name},hidden);
      window.dispatchEvent(new Event("kadr-filter-change"));
      window.dispatchEvent(new Event("kadr-library-change"));
    }));
  if (title.episode) dialog.append(run("Убрать из истории",()=>{
    save("history",title,true);
    window.dispatchEvent(new Event("kadr-library-change"));
  }));
  dialog.onclose = () => dialog.remove();
  dialog.onclick = e => { if(e.target === dialog) dialog.close(); };
  dialog.oncancel = () => dialog.close();
  document.body.append(dialog);
  dialog.showModal();
  dialog.style.left = Math.max(8,Math.min(x,innerWidth-dialog.offsetWidth-18))+"px";
  dialog.style.top = Math.max(8,Math.min(y,innerHeight-dialog.offsetHeight-12))+"px";
}

export function setupCardActions() {
  const main = document.querySelector("main");
  let timer;
  function preview(e) {
    const card = e.target.closest(".grid .card");
    const title = cardTitleData(card);
    if (!title || (e.relatedTarget instanceof Node && card.contains(e.relatedTarget))) return;
    mark(card,has("saved",title));
    clearTimeout(timer);
    if (title.synopsis || title.landscape) return;
    timer = setTimeout(async()=>{
      if (!card.isConnected || !card.matches(":hover,:focus-within")) return;
      const details = await api("title/" + encodeURIComponent(title.slug)).catch(()=>null);
      if (!details?.description || !card.isConnected) return;
      title.synopsis = details.description.slice(0,320);
      const poster = card.querySelector(".poster");
      poster.querySelector(".card-info")?.remove();
      poster.append(el("span",{class:"card-info"},el("span",{},title.synopsis)));
    },500);
  }
  main.addEventListener("pointerover",preview);
  main.addEventListener("focusin",preview);
  main.addEventListener("click",event=>{
    const button = event.target.closest(".quick-save");
    if (button) bookmark(cardTitleData(button.closest(".card")));
  });
  main.addEventListener("contextmenu",event=>{
    const card = event.target.closest(".grid .card");
    if (!cardTitleData(card)) return;
    event.preventDefault();
    menu(card,event.clientX,event.clientY);
  });
}
