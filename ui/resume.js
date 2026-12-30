export function nextEpisode(saved, episodes) {
  if (!saved) return undefined;
  const index = episodes.indexOf(saved.episode);
  const completed = saved.completed || (saved.duration > 0 && saved.position >= saved.duration - 1);
  if (!completed || index < 0 || !episodes[index+1]) return saved;
  return {...saved, episode:episodes[index+1], position:0, duration:0, completed:false};
}

export function resumeNote(entry) {
  if (entry.completed && entry.following) return "Далее · Серия " + entry.following;
  if (entry.completed) return "Серия " + entry.episode + " · Просмотрено";
  const seconds = Math.max(0,Math.floor(entry.position || 0));
  return "Серия " + entry.episode + " · " + Math.floor(seconds/60) + ":" + String(seconds%60).padStart(2,"0");
}
