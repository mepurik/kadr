import { action, el } from "./view.js";
import { wallpaper } from "./wallpaper.js";

const backgrounds = [
  ["static","Геометрия"], ["waves","Японские волны"], ["sakura","Сакура"],
  ["stars","Созвездия"], ["frames","Кадры аниме"], ["custom","Своё фото"],
];
const root = document.documentElement;
const key = "kadr:background";
const prefix = "kadr:look:";
const custom = () => document.querySelector(".user-wall");
const ranges = [
  ["opacity","Видимость фона",0,150,100,"%"],
  ["scale","Размер узора",50,200,100,"%"],
  ["width","Размер карточек",75,145,100,"%"],
  ["radius","Скругление",0,24,9," пкс"],
];

function setting(name, fallback) {
  return localStorage.getItem(prefix + name) ?? fallback;
}

function applyNumber(id, number) {
  const value = id === "radius" ? number + "px" : number / 100;
  root.style.setProperty("--look-" + id, value);
}

function applyAccent(color) {
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    const channels = color.slice(1).match(/../g).map(pair=>parseInt(pair,16)/255);
    const luminance = channels.reduce((sum,c,i) =>
      sum + [0.2126,0.7152,0.0722][i] * (c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4),0);
    const weight = luminance < .22 ? Math.round((1-luminance/.22)*55) : 0;
    root.style.setProperty("--user-color", "color-mix(in srgb, " + color + ", white " + weight + "%)");
    root.dataset.accent = "custom";
  } else {
    root.style.removeProperty("--user-color");
    delete root.dataset.accent;
  }
}

export function startAppearance() {
  const mode = localStorage.getItem(key);
  root.dataset.background = backgrounds.some(([id]) => id === mode) ? mode : "static";
  root.dataset.oled = setting("oled","false");
  root.dataset.glass = setting("glass","true");
  applyAccent(setting("accent",""));
  for (const [id,,min,max,initial] of ranges) {
    const value = Number(setting(id,initial));
    applyNumber(id, value >= min && value <= max ? value : initial);
  }
  if (mode === "custom") wallpaper().catch(() => false).then(ok => {
    if (!ok && root.dataset.background === "custom" && !custom()) root.dataset.background = "static";
  });
}

function slider([id, label, min, max, initial, unit]) {
  const input = el("input",{type:"range", min, max, value:setting(id,initial)});
  const output = el("output",{},input.value + unit);
  input.oninput = () => {
    output.textContent = input.value + unit;
    localStorage.setItem(prefix + id,input.value);
    applyNumber(id,input.valueAsNumber);
  };
  return el("label",{class:"look-slider"},label,input,output);
}

function toggle(id, label) {
  const input = el("input",{type:"checkbox", checked:root.dataset[id] === "true"});
  input.onchange = () => {
    root.dataset[id] = String(input.checked);
    localStorage.setItem(prefix + id, String(input.checked));
  };
  return el("label",{class:"setting-toggle"},input,label);
}

function backgroundPanel() {
  const options = el("div", {class:"wall-options",role:"group","aria-label":"Фон приложения"});
  const upload = el("input",{type:"file",accept:"image/png,image/jpeg,image/webp",hidden:true});
  const message = el("span",{role:"status",class:"muted"});
  const replace = action("Выбрать файл",()=>upload.click());
  const remove = action("Удалить фото",async()=>{
    try {
      await wallpaper(null);
      localStorage.removeItem(prefix + "photo");
      if (root.dataset.background === "custom") select("static");
      update();
    } catch { message.textContent = "Не удалось удалить фон."; }
  });
  const scale = slider(ranges[1]);
  function update() {
    const current = root.dataset.background;
    for (const button of options.children) button.setAttribute("aria-pressed",String(button.dataset.mode === current));
    scale.hidden = ["frames","custom"].includes(current);
    remove.hidden = !custom() && !localStorage.getItem(prefix + "photo");
    message.textContent = current === "frames" ? "Фон главной меняется вместе с баннером." :
      current === "custom" ? "Фото хранится только на этом компьютере." : "";
  }
  function select(mode) {
    root.dataset.background = mode;
    if (mode !== "custom") custom()?.remove();
    localStorage.setItem(key,mode);
    window.dispatchEvent(new Event("kadr-wall-colors"));
    update();
  }
  for (const [id,name] of backgrounds) {
    const button = action("",async()=>{
      if (id === "custom" && !custom()) {
        if (!localStorage.getItem(prefix + "photo") || !await wallpaper().catch(()=>false)) {
          upload.click();
          return;
        }
      }
      select(id);
    },"theme-choice");
    button.dataset.mode = id;
    button.append(el("span",{class:"background-sample " + id,"aria-hidden":"true"}, id === "custom" ? "＋" : ""), el("strong",{},name));
    options.append(button);
  }
  upload.onchange = async()=>{
    const file = upload.files[0];
    if (!file) return;
    upload.value = "";
    try {
      if (await wallpaper(file)) {
        localStorage.setItem(prefix + "photo","1");
        select("custom");
      }
    } catch { message.textContent = "Не удалось открыть фото. Выберите PNG, JPEG или WebP до 20 МБ."; }
  };
  update();
  return el("section",{class:"settings-block"}, el("h2",{},"Фон приложения"),options,
    el("div",{class:"actions"},upload,replace,remove,message),slider(ranges[0]),scale);
}

export function appearancePanel() {
  const color = el("input",{type:"color","aria-label":"Цвет акцента",
    value:setting("accent", root.dataset.theme === "red" ? "#ff6876" : "#e6ecae")});
  color.oninput = () => {
    localStorage.setItem(prefix + "accent", color.value);
    applyAccent(color.value);
  };
  const reset = action("Цвет темы",()=>{
    localStorage.removeItem(prefix + "accent");
    applyAccent("");
    color.value = root.dataset.theme === "red" ? "#ff6876" : "#e6ecae";
  });
  return [backgroundPanel(),el("section",{class:"settings-block"}, el("h2",{},"Интерфейс"),
    el("div",{class:"actions manual-accent"},el("label",{class:"setting-toggle"},"Цвет акцента",color),reset),
    slider(ranges[2]),slider(ranges[3]),toggle("glass","Матовое стекло"),toggle("oled","Чёрный фон OLED"))];
}
