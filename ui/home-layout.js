import { action, el } from "./view.js";

const key = "kadr:home-layout";
export const labels = {
  banner:"Баннер", recent:"Продолжить просмотр", trends:"В тренде", weekly:"Топ-10 недели",
  season:"Новинки сезона", latest:"Недавно вышедшие серии", suggested:"По вашей истории", soon:"Ожидаемые релизы",
};

export function sections(raw) {
  const remaining = new Set(Object.keys(labels));
  const result = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (remaining.delete(item?.id)) result.push({id:item.id, enabled:item.enabled !== false});
    }
  }
  for (const id of remaining) result.push({id, enabled:true});
  return result;
}

export function homeLayout() {
  try { return sections(JSON.parse(localStorage.getItem(key))); }
  catch { return sections(); }
}

export function homePanel() {
  let items = homeLayout();
  const list = el("div",{class:"section-order"});
  const save = () => localStorage.setItem(key,JSON.stringify(items));
  function render() {
    list.replaceChildren(...items.map((item,index)=>{
      const name = labels[item.id];
      const check = el("input",{type:"checkbox", checked:item.enabled});
      check.onchange = () => { item.enabled = check.checked; save(); };
      function move(delta) {
        const label = (delta < 0 ? "Выше" : "Ниже") + " · " + name;
        const button = action(delta < 0 ? "↑" : "↓",()=>{
          const to = index + delta;
          items.splice(to,0,items.splice(index,1)[0]);
          save();
          render();
          list.children[to].querySelector("input").focus({preventScroll:true});
        },"arrow");
        button.title = label;
        button.setAttribute("aria-label",label);
        button.disabled = !items[index+delta];
        return button;
      }
      return el("div",{},el("label",{class:"setting-toggle"},check,name),move(-1),move(1));
    }));
  }
  render();
  return el("section",{class:"settings-block"},el("h2",{},"Разделы главной"),list,
    action("Восстановить порядок и видимость",()=>{items=sections();save();render();}));
}

export function weeklyTop(rows, now) {
  return rows.filter(t => t.previous > now - 7*86400 && t.previous <= now && t.rating > 0)
    .sort((a,b)=> b.rating-a.rating || b.votes-a.votes)
    .slice(0,10).map((t,index)=>({...t,rank:index+1}));
}
