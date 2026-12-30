import { action, api, el, link, notice } from "./view.js";
import { library, save } from "./library.js";
import { isKodik, listenToPlayback, supportsTransport } from "./embedded-playback.js";
import { setupUpscale } from "./upscale.js";
import { createTransport } from "./transport.js";
import { publishWatch, watchChanges, watchState } from "./watch-room.js";

import { nextEpisode } from "./resume.js";

const collator = new Intl.Collator("ru", { numeric: true });

export function player(details, siteLink, savedHistory, signal) {
  const content = el("div");
  const section = el("section", { class: "player", id: "player", "aria-labelledby": "player-heading" },
    el("h2", { id: "player-heading", tabindex: "-1" }, "Смотреть"), content);

  async function load() {
    content.replaceChildren(notice("Загружаем серии и озвучки…"));
    try {
      const videos = await api("videos/" + details.id, signal);
      if (signal.aborted) return;
      content.replaceChildren(videos.length
        ? controls(details.title, siteLink, videos, savedHistory, signal, details.frames)
        : el("div", { class: "notice", role: "status" }, el("p", {}, "Доступных серий пока нет."), siteLink()));
    } catch (error) {
      if (!signal.aborted) content.replaceChildren(notice(error.message, load), siteLink());
    }
  }

  load();
  return section;
}

function controls(title, siteLink, videos, recent, signal, frames) {
  const byEpisode = new Map();
  for (const video of videos) {
    if (!byEpisode.has(video.episode)) byEpisode.set(video.episode, []);
    byEpisode.get(video.episode).push(video);
  }
  const episodes = Array.from(byEpisode.keys()).sort(collator.compare);
  recent = nextEpisode(recent, episodes);
  const episode = el("select");
  const dubbing = el("select");
  const provider = el("select");
  const screen = el("div", { class: "screen" });
  const status = el("p", { class: "muted", role: "status" });
  const watchBanner = el("div", { class: "watch-banner", hidden: true });
  const watchText = el("span", { role: "status" });
  watchBanner.append(watchText, link("Комната", "#watch", "external"));
  let command;
  let playing = false;
  let showProviderMenu = false;
  let hasDuration = false;
  let completed = false;
  let duration = 0;
  let speed = 1;
  let remoteVideo;
  let lastCorrection = 0;
  let lastControl = 0;
  let preferredDub = recent?.dubbing;
  let preferredProvider = recent?.provider;
  let current = null;
  let playback;
  let episodePosition = Math.max(0, Number(recent?.position) || 0);
  let positionEpisode = recent?.episode;
  let lastSaved = 0;
  let trackHistory = true;

  const transport = createTransport(screen, () => open({ autoPlay: true }), signal);
  const heartbeat = setInterval(publish, 1000);
  signal.addEventListener("abort", () => {
    clearInterval(heartbeat);
    playback?.abort();
    if (current) publishWatch(null);
  }, { once: true });

  setOptions(episode, episodes.map(number => [number, /^[0-9]/.test(number) ? "Серия " + number : number]), recent?.episode);

  const play = action("Открыть источник", () => open({ reload: true, autoPlay: true }));
  const prev = action("‹ Назад", () => step(-1));
  const next = action("Далее ›", () => step(1));
  const clear = action("Удалить из истории", () => {
    try { save("history", title, true); } catch { status.textContent = "Не удалось удалить запись."; return; }
    trackHistory = false;
    status.textContent = "Запись удалена из истории.";
    clear.hidden = true;
  });
  clear.hidden = !library("history").some(entry => entry.slug === title.slug);

  function syncDubbing() {
    const options = byEpisode.get(episode.value);
    const names = Array.from(new Set(options.map(video => video.dubbing))).sort(collator.compare);
    setOptions(dubbing, names.map(name => [name, name]), preferredDub, options[0].dubbing);
  }

  function syncProvider() {
    const options = byEpisode.get(episode.value).filter(video => video.dubbing === dubbing.value);
    const unique = new Map();
    for (const video of options) {
      if (!unique.has(video.provider)) unique.set(video.provider, video);
    }
    const preferred = options.find(video => video.provider === preferredProvider);
    setOptions(provider, Array.from(unique.values(), video => [String(video.id), video.provider]), preferred && String(unique.get(preferred.provider).id));
    prev.disabled = guest() || episode.selectedIndex === 0;
    next.disabled = guest() || episode.selectedIndex === episodes.length - 1;
    play.hidden = supportsTransport(selected());
  }

  function selected() {
    return byEpisode.get(episode.value).find(video => String(video.id) === provider.value);
  }

  function open({ reload = false, autoPlay = false, remotePosition } = {}) {
    const video = selected();
    play.hidden = supportsTransport(video);
    if (!video || (!reload && current?.id === video.id)) return;
    if (video.episode !== positionEpisode) episodePosition = 0;
    if (remotePosition !== undefined) episodePosition = remotePosition;
    positionEpisode = video.episode;
    playing = false;
    hasDuration = false;
    completed = false;
    duration = recent?.episode === video.episode && !recent.completed ? Number(recent.duration) || 0 : 0;
    speed = 1;
    command = undefined;
    lastCorrection = Date.now();
    lastControl = 0;
    current = video;
    trackHistory = true;
    playback?.abort();
    playback = new AbortController();
    const frame = el("iframe", {
      title: [title.name, episode.selectedOptions[0].textContent, video.dubbing].join(" · "),
      src: video.url,
      sandbox: "allow-scripts allow-same-origin allow-presentation",
      allow: "autoplay; fullscreen; encrypted-media; picture-in-picture",
      allowfullscreen: true,
    });
    screen.replaceChildren(frame);
    status.textContent = "Серия " + video.episode + " · " + video.dubbing;
    play.textContent = "Перезагрузить источник";
    if (watchState().role === "host") watchText.textContent = isKodik(video) ? "Вы ведущий комнаты." : "Для совместного просмотра выберите Kodik.";
    record(video);
    const adapter = isKodik(video) ? setupUpscale(frame, video.url, transport.reportGpu, playback.signal) : null;
    publish();
    if (supportsTransport(video)) {
      command = listenToPlayback(frame, video, playback.signal, {
        position: episodePosition,
        autoplay: autoPlay,
        skipEnabled: () => !guest() && transport.autoSkip.input.checked,
        playing: value => { if (value) completed = false; playing = value; transport.setPlaying(value); publish(); },
        speed: value => { speed = value; transport.setSpeed(value); publish(); },
        volume: transport.setVolumeFromSource,
        duration: value => { hasDuration = true; duration=value; transport.setDuration(value, video.skips); adapter?.sourceControls(providerMenu()); },
        finishCredits: advance,
        updated: (seconds, force) => {
          if (completed) return;
          episodePosition = seconds;
          transport.showPosition(seconds);
          if (force || Date.now() - lastSaved >= 5000) record(video);
          if (force) publish();
        },
        ended: () => {
          playing = false;
          transport.setPlaying(false);
          episodePosition = 0;
          completed = true;
          record(video);
          publish();
          advance();
        },
      });
    }
    transport.configure(video, {
      ...adapter, command,
      sourceControls: visible => { showProviderMenu = visible; adapter?.sourceControls(providerMenu()); },
    });
    transport.showPosition(episodePosition);
  }

  function providerMenu() {
    return showProviderMenu || !hasDuration;
  }

  function advance() {
    if (guest() || !transport.autoNext.input.checked || next.disabled) return false;
    episode.selectedIndex += 1;
    updateStrip();
    syncDubbing();
    syncProvider();
    open({ autoPlay: true });
    return true;
  }

  function record(video) {
    if (!trackHistory) return;
    try {
      const index = episodes.indexOf(video.episode);
      const entry = {...title, episode:video.episode, dubbing:video.dubbing,
        provider: video.provider, duration, position: episodePosition, completed,
        following: episodes[index+1], still: frames[index] || title.still };
      delete entry.synopsis;
      save("history",entry);
      lastSaved = Date.now();
      clear.hidden = false;
    } catch {
      status.textContent = "Не удалось сохранить запись о просмотре.";
    }
  }

  function guest() {
    return watchState().role === "guest" && !watchState().disconnected;
  }

  function publish() {
    if (!current) return;
    if (!isKodik(current)) {
      if (watchState().role === "host" && watchState().playback) publishWatch(null);
      return;
    }
    publishWatch({ slug: title.slug, episode: current.episode, dubbing: current.dubbing,
      video_id: current.id, seconds: episodePosition, playing, rate: speed });
  }

  const placeholder = () => el("div", { class: "notice" }, "Выберите серию и озвучку, затем запустите плеер.");

  function stopGuestVideo() {
    remoteVideo = undefined;
    if (!current) return;
    playback?.abort();
    current = null;
    command = undefined;
    screen.replaceChildren(placeholder());
    play.textContent = "Открыть источник";
    status.textContent = "";
    transport.configure(selected());
  }

  function syncRoom() {
    const room = watchState();
    const connectedGuest = guest();
    transport.setGuest(connectedGuest);
    const state = connectedGuest ? room.playback : null;
    watchBanner.hidden = room.role === "idle";
    if (room.disconnected) watchText.textContent = "Связь с комнатой прервалась.";
    else if (connectedGuest) watchText.textContent = state ? "Воспроизведением управляет ведущий." : "Ждём серию от ведущего.";
    else if (room.role === "host") watchText.textContent = current && !isKodik(current)
      ? "Для совместного просмотра выберите Kodik." : "Вы ведущий комнаты.";
    episode.disabled = dubbing.disabled = provider.disabled = play.disabled = connectedGuest;
    prev.disabled = connectedGuest || episode.selectedIndex === 0;
    next.disabled = connectedGuest || episode.selectedIndex === episodes.length - 1;

    if (!state || state.slug !== title.slug) {
      if (remoteVideo !== undefined) stopGuestVideo();
      return;
    }
    const candidates = byEpisode.get(state.episode);
    const video = candidates?.find(v => v.id === state.video_id && isKodik(v) && v.dubbing === state.dubbing)
      ?? candidates?.find(v => isKodik(v) && v.dubbing === state.dubbing);
    if (!video) {
      if (remoteVideo !== undefined) stopGuestVideo();
      watchText.textContent = "Эта озвучка через Kodik сейчас недоступна на вашем компьютере.";
      return;
    }
    if (remoteVideo !== video.id) {
      remoteVideo = video.id;
      episode.value = video.episode;
      updateStrip();
      preferredDub = video.dubbing;
      preferredProvider = video.provider;
      syncDubbing();
      syncProvider();
      open({ reload: true, autoPlay: state.playing, remotePosition: state.seconds });
      document.querySelector("#player-heading")?.scrollIntoView();
      return;
    }
    const now = Date.now();
    if (command && now - lastControl >= 1300 && state.playing !== playing) {
      command(state.playing ? "play" : "pause");
      lastControl = now;
    }
    if (command && Math.abs(state.rate - speed) > 0.01) command("speed", { speed: state.rate });
    if (command && now - lastCorrection >= 1900 && Math.abs(episodePosition - state.seconds) > 1.8) {
      command("seek", { seconds: state.seconds });
      lastCorrection = now;
    }
  }

  function changeEpisode() {
    updateStrip();
    syncDubbing();
    syncProvider();
    if (current) open({ autoPlay: playing });
    else transport.configure(selected());
  }

  function step(direction) {
    episode.selectedIndex += direction;
    changeEpisode();
  }

  episode.addEventListener("change", changeEpisode);
  dubbing.addEventListener("change", () => {
    preferredDub = dubbing.value;
    syncProvider();
    if (current) open({ autoPlay: playing });
    else transport.configure(selected());
  });
  provider.addEventListener("change", () => {
    preferredProvider = selected()?.provider;
    play.hidden = supportsTransport(selected());
    if (current) open({ autoPlay: playing });
    else transport.configure(selected());
  });

  syncDubbing();
  syncProvider();
  screen.append(placeholder());
  transport.configure(selected());


  const strip = el("div",{class:"episode-strip","aria-label":"Серии"});
  function updateStrip() {
    const start=Math.max(0,episode.selectedIndex-5);
    strip.replaceChildren(...episodes.slice(start,start+18).map((number,i)=>{
      const button=action("Серия "+number,()=>{
        if(guest())return;
        episode.value=number;
        changeEpisode();
      },"episode-card");
      if(number===episode.value)button.setAttribute("aria-current","true");
      const frame=frames[start+i];
      if(frame)button.prepend(el("img",{src:frame,loading:"lazy",alt:"",title:"Иллюстрация из тайтла, может быть из другой серии"}));
      return button;
    }));
    const active=strip.querySelector("[aria-current]");
    if(active)strip.scrollLeft=active.offsetLeft-strip.offsetLeft-strip.clientWidth/2+active.clientWidth/2;
  }
  updateStrip();
  watchChanges(syncRoom, signal);
  setTimeout(() => { if (!signal.aborted) syncRoom(); }, 0);
  if(new URLSearchParams(location.hash.split("?")[1]).get("play")==="1" && !guest())open({autoPlay:true});
  return el("div", {}, watchBanner,
    el("div", { class: "player-tools" },
      el("label", {}, "Серия", episode),
      el("label", {}, "Озвучка", dubbing),
      el("label", {}, "Плеер", provider),
      play),
    transport.shell,
    strip,
    el("div", { class: "player-bottom" }, el("div", { class: "actions" }, prev, next), status, siteLink()),
    el("div", { class: "actions player-history" }, clear));
}

function setOptions(select, items, preferred, fallback) {
  select.replaceChildren(...items.map(([value, name]) => el("option", { value }, name)));
  const selected = items.find(([value]) => value === preferred)
    ?? items.find(([value]) => value === fallback);
  if (selected) select.value = selected[0];
}
