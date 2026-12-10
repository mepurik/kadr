export function library(kind) {
  try {
    const data = JSON.parse(localStorage.getItem("kadr:" + kind) ?? "[]");
    return Array.isArray(data) ? data.filter(row => row?.slug && row?.name) : [];
  } catch {
    return [];
  }
}

export function save(kind, title, remove = false) {
  const entries = library(kind).filter(row => row.slug !== title.slug);
  if (!remove) entries.unshift(title);
  localStorage.setItem("kadr:" + kind, JSON.stringify(entries.slice(0, 1000)));
}
