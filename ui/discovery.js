import { action, api, credit, el, link, notice, titleRoute, updateArtwork } from "./view.js";
import { library } from "./library.js";
import { backdrop, detailsFor, enrich, refreshPosters, scheduleCards } from "./metadata.js";
import { filtered, preferences } from "./filters.js";
import { shelf } from "./shelf.js";

export async function collection(list, signal, page=1, genre="") {
  const result = await api("collection?" + new URLSearchParams({list,page,genre}),signal);
  await enrich(result.titles);
  result.titles = await filtered(result.titles, signal);
  return result;
}

class Billboard extends HTMLElement {
  connectedCallback() {
    this.className="billboard";
    this.controller=new AbortController();
    this.index ??= 0;
    this.show(this.index);
  }
  disconnectedCallback() {
    clearTimeout(this.timer);
    this.controller.abort();
    this.slides?.clear();
  }
  async show(index) {
    clearTimeout(this.timer);
    this.index=index;
    const signal=this.controller.signal;
    const title=this.items[index];
    this.slides ??= new Map();
    if (!this.slides.has(index)) this.slides.set(index,detailsFor(title.slug,signal).catch(()=>null));
    const details=await this.slides.get(index);
    if(signal.aborted || this.index!==index) return;
    const src = backdrop(title.slug, details?.frames, details?.background || title.poster);
    const image = el("img", {class:"still", alt:"", src});
    image.onload = () => {
      if (this.ambient && !signal.aborted && this.firstChild === image) this.ambient.src = image.src;
    };
    image.onerror=()=>{image.onerror=null;image.src=title.fallback || title.poster;};
    const nav=el("div",{class:"dots"},...this.items.map((t,i)=>{
      const dot=action("",()=>this.show(i),"dot");
      dot.title=t.name;dot.setAttribute("aria-label",t.name);
      if(i===index) dot.setAttribute("aria-current","true");
      return dot;
    }));
    const pause=action(this.paused?"▶":"Ⅱ",()=>{
      this.paused=!this.paused;
      pause.textContent=this.paused?"▶":"Ⅱ";
      pause.title=this.paused?"Продолжить смену кадров":"Остановить смену кадров";
    },"pause-slides");
    pause.title=this.paused?"Продолжить смену кадров":"Остановить смену кадров";
    if(!matchMedia("(prefers-reduced-motion: reduce)").matches && this.items.length>1){
      nav.append(pause);
      const rotate=()=>{
        if(this.paused || document.hidden || this.getBoundingClientRect().bottom<0 || this.matches(":hover, :focus-within")) this.timer=setTimeout(rotate,2500);
        else this.show((index+1)%this.items.length);
      };
      this.timer=setTimeout(rotate,10500);
    }
    const meta=[title.rating?"★ "+title.rating.toFixed(1):null,title.year,...(details?.genres || []).slice(0,2).map(g=>g.name)].filter(Boolean);
    this.replaceChildren(image,el("div",{class:"bill-copy"},
      el("div",{class:"film-meta"},meta.join("   ·   ")),el("h1",{title:title.name},title.name),
      el("p",{},details?.description||""),
      el("div",{class:"actions"},link("▶   Смотреть",titleRoute(title)+"&play=1","button primary"),link("О тайтле",titleRoute(title))),credit(title)),nav);
  }
}
customElements.define("kadr-billboard",Billboard);

function recentShelf(entries) {
  const history=entries.map(t=>({...t,note:"Серия "+t.episode+" · "+Math.floor((t.position||0)/60)+" мин"}));
  return shelf("Продолжить просмотр",history);
}

async function latest(signal) {
  const items=(await api("schedule",signal)).filter(i=>i.aired && i.previous && i.previous<=Date.now()/1000)
    .sort((a,b)=>b.previous-a.previous).slice(0,20);
  await scheduleCards(items,signal);
  const titles=items.map(entry=>({...entry.title,note:"Серия "+entry.aired}));
  return filtered(titles,signal);
}

function suggestions(rows, watched) {
  const skip=new Set(watched.map(t=>t.slug));
  const seeds=watched.slice(0,12);
  const interests=seeds.flatMap(t=>t.tags || []);
  const weight=t=>interests.filter(tag=>t.tags.includes(tag)).length;
  return rows.filter(t=>!skip.has(t.slug) && weight(t)>0).sort((a,b)=>weight(b)-weight(a)).slice(0,12);
}

export async function home(main,signal) {
  const top=el("div"), lower=el("div");
  const entries = library("history").slice(0,14);
  const recent = el("div", {}, recentShelf(entries));
  const ambient = document.documentElement.dataset.background === "frames"
    ? el("img", {class:"ambient", alt:""}) : null;
  main.replaceChildren(top, recent, lower);
  if (ambient) main.prepend(ambient);
  top.append(notice("Загружаем подборки…"));
  const rows=(await collection("ongoing",signal)).titles;
  if(signal.aborted)return;
  const banner=el("kadr-billboard");
  banner.ambient = ambient;
  const refreshed = refreshPosters(entries,signal).then(() => {
    if (signal.aborted) return;
    recent.querySelectorAll(".card").forEach((card, i) => updateArtwork(card, entries[i]));
  });
  banner.items=rows.filter(t=>t.poster).slice(0,5);
  top.replaceChildren(...(banner.items.length?[banner]:[]));
  const trends=shelf("В тренде",rows.slice(0,16));
  if(trends)lower.append(trends);
  const f=preferences();
  const sources=[
    ["Новинки сезона",()=>collection("new",signal).then(r=>r.titles.filter(t=>t.year===new Date().getFullYear() && t.season===Math.floor(new Date().getMonth()/3)+1))],
    ["Недавно вышедшие серии",()=>latest(signal)],
    ["По вашей истории",async()=>{
      if (!entries.length) return [];
      await refreshed;
      if (signal.aborted) return [];
      return suggestions((await collection("popular",signal)).titles, entries);
    }],
    ["Ожидаемые релизы",async()=>f.soon||f.playable?[]:(await collection("soon",signal)).titles]
  ];
  for(const [name,load] of sources){
    if(signal.aborted)return;
    const slot=el("div");
    lower.append(slot);
    async function fill(){
      try{
        const titles=await load();
        const section=shelf(name,titles.slice(0,16));
        if(!signal.aborted)slot.replaceChildren(...(section?[section]:[]));
      }catch(error){if(!signal.aborted)slot.replaceChildren(notice(name+" · "+error.message,fill));}
    }
    await fill();
  }
  if(!signal.aborted && !main.querySelector(".shelf"))lower.append(notice("Нет тайтлов с такими фильтрами."),link("Настроить фильтры","#settings"));
}
