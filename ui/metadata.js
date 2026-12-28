import { api } from "./view.js";

const records = new Map();
const pending = new Map();
function merge(title) {
  const item = records.get(title.shiki);
  if (!item) return;
  title.source = item.url;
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
  return titles.map(merge);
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
  if (record?.description) details.description = record.description.replace(/\[\/?[a-z_]+(?:=[^\]]+)?\]/gi, "");
  const frames = record?.screenshots?.map(s => s.originalUrl).filter(url => url.startsWith("https://"));
  if (frames?.length) {
    details.frames = frames;
    details.background = frames[0];
  }
  return details;
}
