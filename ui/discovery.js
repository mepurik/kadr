import { action, api, credit, el, link, notice, titleRoute, updateArtwork } from "./view.js";
import { library } from "./library.js";
import { backdrop, detailsFor, enrich, refreshPosters, scheduleCards } from "./metadata.js";
import { filtered, preferences } from "./filters.js";
import { homeLayout, labels, weeklyTop } from "./home-layout.js";
import { resumeNote } from "./resume.js";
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

async function releases(signal, includeWeek) {
  const now = Date.now()/1000;
  const items = (await api("schedule",signal))
    .filter(i => i.aired && i.previous && i.previous <= now)
    .sort((a,b) => b.previous - a.previous)
    .filter((item,i) => i < 20 || (includeWeek && item.previous > now - 7*86400));
  for (let i=0; i<items.length && !signal.aborted; i+=50) {
    await scheduleCards(items.slice(i,i+50),signal);
  }
  return filtered(items.map(entry=>({...entry.title, previous:entry.previous, note:"Серия "+entry.aired})),signal);
}

function suggestions(rows, watched) {
  const skip=new Set(watched.map(t=>t.slug));
  const seeds=watched.slice(0,12);
  const interests=seeds.flatMap(t=>t.tags || []);
  const weight=t=>interests.filter(tag=>t.tags.includes(tag)).length;
  return rows.filter(t=>!skip.has(t.slug) && weight(t)>0).sort((a,b)=>weight(b)-weight(a)).slice(0,12);
}

export async function home(main,signal) {
  const slots = new Map(homeLayout().filter(s=>s.enabled).map(s=>[s.id,el("div",{"data-section":s.id})]));
  const ambient = document.documentElement.dataset.background === "frames" && slots.has("banner")
    ? el("img", {class:"ambient", alt:""}) : null;
  const loading = notice("Загружаем подборки…");
  main.replaceChildren(...slots.values(), loading);
  if (ambient) main.prepend(ambient);
  if (!slots.size) {
    main.replaceChildren(notice("Все разделы главной отключены."),link("Настроить главную","#settings"));
    return;
  }
  const entries = library("history").slice(0,14);
  const recent = slots.get("recent");
  if (recent && entries.length) {
    const titles = entries.map(t=>({...t,note:resumeNote(t),landscape:true}));
    recent.append(shelf(labels.recent,titles));
  }
  let ongoing, calendar, refreshed;
  function refreshHistory() {
    return refreshed ??= refreshPosters(entries,signal).then(() => {
      if (signal.aborted || !recent) return;
      recent.querySelectorAll(".card").forEach((card,i) => updateArtwork(card,entries[i]));
    });
  }
  const f = preferences();
  async function load(id) {
    if (id === "trends" || id === "banner") {
      const rows = await (ongoing ??= collection("ongoing",signal).then(r=>r.titles));
      if (id === "trends") return rows;
      const banner = el("kadr-billboard");
      banner.items = rows.filter(t=>t.poster).slice(0,5);
      banner.ambient = ambient;
      if (!signal.aborted && banner.items.length) slots.get(id).replaceChildren(banner);
      return [];
    }
    if (id === "latest" || id === "weekly") {
      const rows = await (calendar ??= releases(signal,slots.has("weekly")));
      return id === "weekly" ? weeklyTop(rows,Date.now()/1000) : rows;
    }
    if (id === "suggested" && entries.length) {
      await refreshHistory();
      if (!signal.aborted) return suggestions((await collection("popular",signal)).titles,entries);
    }
    if (id === "season") {
      const now = new Date();
      return (await collection("new",signal)).titles.filter(t=>t.year===now.getFullYear() &&
        t.season===Math.floor(now.getMonth()/3)+1);
    }
    if (id === "soon" && !f.soon && !f.playable) return (await collection("soon",signal)).titles;
    return [];
  }
  for (const [id,slot] of slots) {
    if (signal.aborted) return;
    if (id === "recent") continue;
    async function fill() {
      try {
        const titles = await load(id);
        if (!signal.aborted && titles.length) {
          const section = shelf(labels[id],titles.slice(0,16));
          if (id === "weekly") {
            section.querySelector(".shelf-head").after(el("p",{class:"weekly-note"},"По рейтингу тайтлов с новой серией за последние 7 дней"));
          }
          slot.replaceChildren(section);
        }
      } catch (error) {
        if (id === "weekly" || id === "latest") calendar = undefined;
        if (id === "trends" || id === "banner") ongoing = undefined;
        if (!signal.aborted) slot.replaceChildren(notice(labels[id]+" · "+error.message,fill));
      }
    }
    await fill();
    if (recent && entries.length) void refreshHistory();
  }
  if (signal.aborted) return;
  if (recent && entries.length) void refreshHistory();
  loading.remove();
  if (!main.querySelector(".shelf, kadr-billboard, .notice")) {
    main.append(notice("Нет доступных подборок. Проверьте разделы главной и фильтры."),link("Настройки","#settings"));
  }
}
