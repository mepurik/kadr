import { action, el } from "./view.js";
import { colorsFromPhoto } from "./wallpaper.js";
import { changeColor, editable, isColor, lowContrast, readPalette, resolvePalette, roles } from "./palette.js";

const key = "kadr:adaptive-palette";
const root = document.documentElement;
let saved;

function apply() {
  const colors = saved?.manual ? resolvePalette(saved) : null;
  for (const role of roles) {
    const token = "--adaptive-" + role;
    if (colors) root.style.setProperty(token,colors[role]);
    else root.style.removeProperty(token);
  }
}

export function restorePalette() {
  saved = readPalette(localStorage.getItem(key));
  apply();
}

function activeColors() {
  const css = getComputedStyle(root);
  return Object.fromEntries(roles.map(role => [role,css.getPropertyValue("--adaptive-"+role).trim()]));
}

export function paletteEditor(signal) {
  const upload = el("input",{type:"file",accept:"image/png,image/jpeg,image/webp",hidden:true});
  const message = el("p",{class:"palette-message",role:"status"});
  const chips = el("div",{class:"palette-chips"});
  const controls = new Map();
  let revision = 0;

  const auto = action("По фону",()=>{ if (saved?.manual) commit({...saved,manual:false}); },"palette-mode");
  const manual = action("Своя палитра",()=>commit(saved ? {...saved,manual:true} :
    {manual:true,base:activeColors(),edits:{}}),"palette-mode");
  const pick = action("Взять цвета из фото",()=>upload.click(),"button palette-import");
  const reset = action("Сбросить правки",()=>commit({...saved,edits:{}}),"palette-reset");

  function update(error) {
    const colors = activeColors();
    const custom = !!saved?.manual;
    auto.setAttribute("aria-pressed",String(!custom));
    manual.setAttribute("aria-pressed",String(custom));
    reset.hidden = !custom || !Object.keys(saved.edits).length;
    for (const [role,{input,hex}] of controls) {
      if (input.value !== colors[role]) input.value = colors[role];
      if (document.activeElement !== hex) hex.value = colors[role];
      const oled = role === "canvas" && root.dataset.oled === "true";
      input.disabled = hex.disabled = oled;
      input.parentElement.title = oled ? "Для изменения фона отключите OLED" : editable[role];
    }
    const warning = custom && lowContrast(colors);
    message.classList.toggle("warning",!!error || warning);
    message.textContent = error || (warning ? "Низкий контраст. Проверьте текст и акцент на выбранном фоне." :
      custom ? "Цвета сохранены отдельно от фона. Нажмите на кружок или введите HEX." :
      "Цвета зависят от фона. Чтобы изменить их отдельно, выберите фото или нажмите на кружок.");
  }

  function commit(value) {
    revision++;
    localStorage.setItem(key,JSON.stringify(value));
    saved = value;
    apply();
    update();
  }

  function edit(role,color) {
    commit(changeColor(saved?.manual ? saved : {base:activeColors(),edits:{}},role,color));
  }

  for (const [role,label] of Object.entries(editable)) {
    const input = el("input",{type:"color","aria-label":label,"data-role":role});
    const hex = el("input",{type:"text",maxlength:7,spellcheck:"false","aria-label":label+" HEX"});
    input.oninput = () => edit(role,input.value);
    hex.oninput = () => {
      const color = "#" + hex.value.trim().replace(/^#/,"").toLowerCase();
      if (isColor(color)) edit(role,color);
    };
    hex.onfocus = () => hex.select();
    hex.onblur = () => { hex.value = input.value; };
    hex.onkeydown = event => {
      if (event.key === "Enter" || event.key === "Escape") hex.blur();
    };
    controls.set(role,{input,hex});
    chips.append(el("div",{class:"palette-chip"},el("label",{},input,label),hex));
  }

  upload.onchange = async()=>{
    const file = upload.files[0];
    upload.value = "";
    if (!file) return;
    const id = ++revision;
    message.textContent = "Подбираем цвета…";
    try {
      const base = await colorsFromPhoto(file);
      if (signal.aborted || id !== revision) return;
      if (!base) return update("Фото полностью прозрачное. Выберите другое изображение.");
      commit({manual:true,base,edits:{}});
    } catch {
      if (!signal.aborted && id === revision) update("Не удалось получить цвета. Выберите PNG, JPEG или WebP до 20 МБ.");
    }
  };

  window.addEventListener("kadr-wall-colors",()=>update(),{signal});
  const observer = new MutationObserver(()=>update());
  observer.observe(root,{attributes:true,attributeFilter:["data-oled"]});
  signal.addEventListener("abort",()=>observer.disconnect(),{once:true});
  update();
  return el("div",{class:"adaptive-note"},
    el("div",{class:"palette-tools"},el("div",{class:"palette-modes",role:"group","aria-label":"Источник цветов"},auto,manual),pick,upload),
    chips,el("div",{class:"palette-caption"},message,reset));
}
