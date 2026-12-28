import { miniCommand } from "./mini-window.js";
import { el } from "./view.js";

export function setupCinema() {
  const bar = document.querySelector(".topbar");
  const fold = document.querySelector("#fold");
  function resize() {
    const compact = localStorage.getItem("kadr:rail") === "small";
    document.body.classList.toggle("compact", compact);
    fold.title = compact ? "Развернуть меню" : "Свернуть меню";
    fold.setAttribute("aria-label", fold.title);
  }
  resize();
  fold.onclick = () => {
    if (matchMedia("(max-width:1050px)").matches) {
      document.body.classList.remove("compact");
      document.body.classList.toggle("menu-open");
      return;
    }
    localStorage.setItem("kadr:rail", document.body.classList.contains("compact") ? "wide" : "small");
    resize();
  };
  const icons = {
    home:"M3 10 12 3 21 10V21H15V14H9V21H3Z",
    catalog:"M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z",
    schedule:"M4 5H20V21H4ZM4 10H20M8 3V7M16 3V7M9 15H11",
    saved:"M6 3H18V21L12 17 6 21Z",
    history:"M3 5V11H9M3 11A9 9 0 1 1 5 18M12 7V12L16 14",
    watch:"M8 12A4 4 0 1 0 8 4 4 4 0 1 0 8 12M1 21Q1 15 8 15T15 21M16 4Q23 8 16 12M17 15Q22 16 22 21",
    settings:"M3 7H7M11 7H21M3 17H13M17 17H21M7 5H11V9H7ZM13 15H17V19H13Z"
  };
  for (const a of bar.querySelectorAll("[data-nav]")) {
    a.onclick=()=>document.body.classList.remove("menu-open");
    a.title = a.textContent;
    a.setAttribute("aria-label", a.title);
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    const path = document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",icons[a.dataset.nav]);
    svg.append(path);
    a.replaceChildren(svg,el("span",{},a.title));
  }
  for (const button of bar.querySelectorAll("[data-window]")) button.onclick = () => miniCommand(button.dataset.window);
  bar.onpointerdown = e => { if (e.target === bar && !e.button) void miniCommand("drag"); };
  bar.ondblclick = e => { if (e.target === bar) void miniCommand("maximize"); };
  const grip = el("div",{class:"window-grip"});
  grip.onpointerdown = () => miniCommand("resize");
  document.body.append(grip);
}
