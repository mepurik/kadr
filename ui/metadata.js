import { api } from "./view.js";

const records = new Map();
const pending = new Map();
const catalog = new Map();

function remember(title) {
  if (!title.slug || !title.poster) return;
  if (catalog.size >= 400) catalog.delete(catalog.keys().next().value);
  catalog.set(title.slug, title);
}
function plainText(text) {
  return text.replace(/\[\/?[a-z_]+(?:=[^\]]+)?\]/gi, "");
}

function merge(title) {
  const item = records.get(title.shiki);
  if (!item) return;
  title.source = item.url;
  const still = item.screenshots?.find(frame=>frame.originalUrl?.startsWith("https://"));
  if (still) title.still = still.originalUrl;
  if (item.description) title.synopsis = plainText(item.description).slice(0,320);
  title.name = item.russian || title.name;
  if (item.score) {
    title.rating = item.score;
    title.votes = item.scoresStats?.reduce((sum, bin) => sum + bin.count, 0) ?? title.votes;
  }
  title.tags = [...new Set([...(title.tags || []), ...(item.genres || []).map(g => g.russian)])];
  if (item.poster?.originalUrl?.startsWith("https://")) {
    title.fallback ||= title.poster;
    title.poster = item.poster.originalUrl;
  }
  return item;
}

export async function enrich(titles) {
  const ids = [...new Set(titles.map(t => t.shiki).filter(Boolean))];
  const missing = ids.filter(id => !records.has(id) && !pending.has(id));
  while (missing.length) {
    const group = missing.splice(0, 50);
    const task = api("shiki?ids=" + group.join(",")).then(items => {
      for (const item of items) {
        if (!group.includes(Number(item.id))) continue;
        if (records.size >= 300) records.delete(records.keys().next().value);
        records.set(Number(item.id), item);
      }
    }).catch(() => {}).finally(() => group.forEach(id => pending.delete(id)));
    group.forEach(id => pending.set(id, task));
  }
  await Promise.all(ids.map(id => pending.get(id)));
  const items = titles.map(merge);
  titles.filter(t => !t.episode).forEach(remember);
  return items;
}

// Only copy presentation fields. A catalog entry never owns playback progress.
export async function refreshPosters(entries, signal) {
  const unresolved = entries.filter(t => !t.shiki && !catalog.has(t.slug) && !t.source);
  for (let i = 0; i < unresolved.length && !signal.aborted; i += 3) {
    await Promise.all(unresolved.slice(i, i + 3).map(async entry => {
      const detail = await api("title/" + encodeURIComponent(entry.slug), signal).catch(() => null);
      if (detail?.title.slug === entry.slug) {
        detail.title.still = detail.background;
        remember(detail.title);
      }
    }));
  }
  if (signal.aborted) return;
  const titles = entries.map(entry => catalog.get(entry.slug) || {...entry});
  await enrich(titles);
  if (signal.aborted) return;
  titles.forEach((title, i) => {
    const entry = entries[i];
    if (entry.shiki && title.shiki && entry.shiki !== title.shiki) return;
    if (entry.source && !title.source) return;
    for (const key of ["shiki", "poster", "fallback", "source", "tags", "rating", "votes", "state", "still", "synopsis"]) {
      if (key === "still" && entry.still) continue;
      if (title[key] != null) entry[key] = title[key];
    }
  });
}

const lastFrame = new Map();
export function backdrop(slug, frames, fallback) {
  const choices = [...new Set((frames || []).filter(Boolean))];
  if (!choices.length) return fallback;
  const previous = lastFrame.get(slug);
  const index = choices.indexOf(previous);
  const next = index < 0 ? Math.floor(Math.random() * choices.length) : (index + 1) % choices.length;
  if (lastFrame.size >= 200) lastFrame.delete(lastFrame.keys().next().value);
  lastFrame.set(slug, choices[next]);
  return choices[next];
}

export async function scheduleCards(entries,signal) {
  const ids = entries.map(e=>e.title.video_id).filter(Boolean);
  if (!ids.length) return;
  const rows=await api("lookup?ids="+ids.join(","),signal).catch(()=>[]);
  if(signal.aborted)return;
  const info=await enrich(rows);
  for(const entry of entries){
    const index=rows.findIndex(t=>t.video_id===entry.title.video_id);
    if(index<0)continue;
    entry.title=rows[index];
    const next=Date.parse(info[index]?.nextEpisodeAt);
    if(next>Date.now())entry.next_date=next/1000;
  }
}

export async function detailsFor(slug, signal) {
  const details = await api("title/" + encodeURIComponent(slug), signal);
  const [record] = await enrich([details.title]);
  if (record?.description) details.description = plainText(record.description);
  const frames = record?.screenshots?.map(s => s.originalUrl).filter(url => url.startsWith("https://"));
  if (frames?.length) {
    details.frames = frames;
    details.background = frames[0];
  }
  details.title.still ||= details.background;
  details.title.synopsis ||= details.description?.slice(0,320);
  return details;
}
