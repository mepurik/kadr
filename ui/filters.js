import { action, api, el } from "./view.js";
import { library, save } from "./library.js";

const key = "kadr:catalog-filters";
export function preferences() {
  try { return JSON.parse(localStorage.getItem(key)) || {}; }
  catch { return {}; }
}

export function accepts(title, f, hidden) {
  const tags = title.tags || [];
  if (hidden.has(title.slug) || (title.rating || 0) < (f.rating || 0) || (title.votes || 0) < (f.votes || 0)) return false;
  if (f.children && tags.some(tag => /детск|для детей/i.test(tag))) return false;
  if (f.japan && tags.includes("Не японское")) return false;
  if (f.chinese && tags.includes("Китайское 3D")) return false;
  if (f.soon && title.state === "announcement") return false;
  if (f.short && /короткометраж|малометраж/i.test(title.kind)) return false;
  if (f.special && /спешл|спецвыпуск|special|ova|ona/i.test(title.kind)) return false;
  const excluded = (f.exclude || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  return !tags.some(tag => excluded.includes(tag.toLowerCase()));
}

const available = new Map();
let work = Promise.resolve();
async function playable(title, signal) {
  if (signal.aborted || title.state === "announcement") return false;
  let id = title.video_id;
  if (!id) id = (await api("title/" + encodeURIComponent(title.slug), signal)).id;
  if (!available.has(id) || available.get(id).expires<Date.now()) {
    const videos = await api("videos/" + id, signal);
    available.set(id, {present:videos.length > 0,expires:Date.now()+300000});
  }
  return available.get(id).present;
}

export async function filtered(rows, signal) {
  const f = preferences();
  const hidden = new Set(library("hidden").map(t => t.slug));
  const result = rows.filter(t => accepts(t, f, hidden));
  if (!f.playable) return result;
  const keep = [];
  for (let i=0; i<result.length && !signal.aborted; i+=3) {
    const batch = result.slice(i,i+3);
    const task = work.then(() => Promise.all(batch.map(t => playable(t,signal))));
    work = task.catch(() => {});
    const valid = await task;
    keep.push(...batch.filter((_, n) => valid[n]));
  }
  return keep;
}

export function filterPanel() {
  const f = preferences();
  const persist = () => localStorage.setItem(key,JSON.stringify(f));
  const panel = el("section",{class:"settings-block filters"},el("h2",{},"Фильтрация каталога"));
  for (const [id,label] of Object.entries({
    children:"Скрывать детские тайтлы",japan:"Скрывать тайтлы с меткой «Не японское»",
    chinese:"Скрывать китайское 3D",soon:"Скрывать анонсы",short:"Скрывать короткометражки",
    special:"Скрывать спецвыпуски, OVA и ONA",playable:"Только с доступными сериями (загрузка дольше)"
  })) {
    const input=el("input",{type:"checkbox",checked:!!f[id]});
    input.onchange=()=>{f[id]=input.checked;persist();};
    panel.append(el("label",{class:"setting-toggle"},input,label));
  }
  for (const [id,label,max,step] of [["rating","Минимальный рейтинг",10,0.1],["votes","Минимум оценок",10000000,1],["exclude","Исключить жанры через запятую"]]) {
    const input=el("input",{type:max?"number":"text",min:0,max,step,value:f[id]??(max?0:""),placeholder:max?null:"Меха, Спорт"});
    input.oninput=()=>{if(input.validity.valid){f[id]=max?Number(input.value):input.value;persist();}};
    panel.append(el("label",{},label,input));
  }
  panel.append(el("p",{class:"muted"},"Скрытые тайтлы можно вернуть здесь. История и закладки сохраняются."));
  for(const title of library("hidden")){
    const row=action("Вернуть · "+title.name,()=>{save("hidden",title,true);row.remove();});
    panel.append(row);
  }
  panel.append(action("Сбросить фильтры",()=>{localStorage.removeItem(key);panel.replaceWith(filterPanel());}));
  return panel;
}
