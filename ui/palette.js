export const editable = {
  canvas:"Фон", surface:"Панели", raised:"Выделение",
  line:"Границы", muted:"Подписи", accent:"Акцент",
};
export const roles = [...Object.keys(editable), "text", "ink"];

export function isColor(value) {
  return typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);
}

export function readPalette(raw) {
  try {
    const saved = JSON.parse(raw);
    if (!roles.every(key => isColor(saved?.base?.[key]))) return null;
    const edits = {};
    for (const role of Object.keys(editable)) {
      if (isColor(saved.edits?.[role])) edits[role] = saved.edits[role];
    }
    const base = Object.fromEntries(roles.map(role => [role,saved.base[role]]));
    return {manual:saved.manual === true, base, edits};
  } catch { return null; }
}

export function changeColor(current, role, color) {
  if (!Object.hasOwn(editable,role) || !isColor(color)) return current;
  const edits = {...current.edits};
  if (color === current.base[role]) delete edits[role];
  else edits[role] = color;
  return {manual:true,base:current.base,edits};
}

function luminance(color) {
  return color.slice(1).match(/../g).reduce((sum, pair, i) => {
    const c = parseInt(pair,16) / 255;
    return sum + [0.2126,0.7152,0.0722][i] * (c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  },0);
}

function contrast(a,b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}

export function resolvePalette({base, edits}) {
  const colors = {...base,...edits};
  if (contrast(colors.ink,colors.accent) < 4.5) {
    colors.ink = luminance(colors.accent) > .179 ? "#000000" : "#ffffff";
  }
  if (contrast(colors.text,colors.surface) < 4.5) {
    colors.text = luminance(colors.surface) > .179 ? "#000000" : "#ffffff";
  }
  return colors;
}

export function lowContrast(colors) {
  return [colors.canvas,colors.surface,colors.raised].some(background =>
    contrast(colors.text,background) < 4.5 || contrast(colors.muted,background) < 3 ||
    contrast(colors.accent,background) < 3);
}
