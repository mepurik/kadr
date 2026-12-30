function decodePhoto(image) {
  if (!["image/jpeg","image/png","image/webp"].includes(image.type) || image.size > 20 * 1024 * 1024) {
    throw Error("Выберите PNG, JPEG или WebP до 20 МБ.");
  }
  return createImageBitmap(image);
}

// A palette-only import never enters the wallpaper store or the visible canvas.
export async function colorsFromPhoto(file) {
  const bitmap = await decodePhoto(file);
  try { return await samplePalette(bitmap); }
  finally { bitmap.close(); }
}

async function samplePalette(bitmap) {
  const sample = document.createElement("canvas");
  sample.width = Math.min(24, bitmap.width);
  sample.height = Math.min(24, bitmap.height);
  const context = sample.getContext("2d", {willReadFrequently:true});
  context.imageSmoothingEnabled = false;
  context.drawImage(bitmap, 0, 0, sample.width, sample.height);
  const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
  const response = await fetch("/api/palette", {
    method:"POST", headers:{"content-type":"application/octet-stream"}, body:pixels,
  });
  if (!response.ok) throw Error("Не удалось подобрать палитру.");
  return response.json();
}

function setPalette(colors) {
  const root = document.documentElement;
  for (const role of ["canvas","surface","raised","line","text","muted","accent","ink"]) {
    if (colors) root.style.setProperty("--photo-" + role, colors[role]);
    else root.style.removeProperty("--photo-" + role);
  }
  root.toggleAttribute("data-photo-palette", Boolean(colors));
  window.dispatchEvent(new Event("kadr-wall-colors"));
}

async function imageStore(value) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("kadr-wallpaper", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("images");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("images", value === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("images");
      const request = value === undefined ? store.get("wall") :
        value === null ? store.delete("wall") : store.put(value, "wall");
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

let generation = 0;
export async function wallpaper(file) {
  const version = ++generation;
  if (file === null) {
    await imageStore(null);
    if (version !== generation) return;
    setPalette(null);
    document.querySelector(".user-wall")?.remove();
    return;
  }
  const saved = file ? null : await imageStore();
  const image = file ?? saved?.image ?? saved;
  if (!image) return false;
  let colors = saved?.colors;
  const bitmap = await decodePhoto(image);
  const canvas = document.createElement("canvas");
  canvas.className = "user-wall";
  canvas.setAttribute("aria-hidden", "true");
  try {
    if (colors === undefined) colors = await samplePalette(bitmap);
    const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally { bitmap.close(); }
  if (version !== generation) return false;
  if (file || saved instanceof Blob) await imageStore({image, colors});
  if (version !== generation) return false;
  document.querySelector(".user-wall")?.remove();
  document.body.prepend(canvas);
  setPalette(colors);
  return true;
}
