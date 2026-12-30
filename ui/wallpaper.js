// Keep the chosen image inside this WebView profile. Only decoded pixels reach the page.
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
    document.querySelector(".user-wall")?.remove();
    return;
  }
  const image = file ?? await imageStore();
  if (!image) return false;
  if (!["image/jpeg","image/png","image/webp"].includes(image.type) || image.size > 20 * 1024 * 1024) {
    throw Error("Выберите PNG, JPEG или WebP до 20 МБ.");
  }
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement("canvas");
  canvas.className = "user-wall";
  canvas.setAttribute("aria-hidden", "true");
  try {
    const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally { bitmap.close(); }
  if (version !== generation) return false;
  if (file) await imageStore(file);
  if (version !== generation) return false;
  document.querySelector(".user-wall")?.remove();
  document.body.prepend(canvas);
  return true;
}
