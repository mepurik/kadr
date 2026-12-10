import { action, el } from "./view.js";
import { isKodik, supportsTransport } from "./embedded-playback.js";
import { miniWindowControls, windowMode } from "./mini-window.js";
import { playerPreference, upscaleSelect } from "./personalization.js";
import { skipAt, skipRanges } from "./skip-ranges.js";

const rates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function createTransport(screen, start, signal) {
  const cue = el("output", { class: "transport-clock" }, "0:00 / 0:00");
  const timeline = el("input", { type: "range", min: 0, max: 1, step: 0.1, value: 0, "aria-label": "Позиция видео" });
  const marks = el("div", { class: "transport-marks", "aria-hidden": "true" });
  const play = icon("▶", "Воспроизвести", toggle);
  const mute = icon("◖", "Выключить звук", () => {
    setVolume(volume.valueAsNumber > 0 ? 0 : previousVolume);
    rememberVolume();
  });
  const volume = el("input", { type: "range", min: 0, max: 1, step: 0.01, value: 1, "aria-label": "Громкость" });
  const rate = el("select", { "aria-label": "Скорость воспроизведения" },
    ...rates.map(value => el("option", { value }, value + "×")));
  const fullscreen = icon("⛶", "Полноэкранный режим", async () => {
    try {
      if (windowMode() === "fullscreen") { await mini.send("normal"); return; }
      if (windowMode() === "mini") { await mini.send("fullscreen"); return; }
      if (document.fullscreenElement === shell) await document.exitFullscreen();
      else await shell.requestFullscreen();
    } catch {
      feedback.textContent = "Не удалось открыть полноэкранный режим.";
    }
  });
  const skip = action("", () => {
    const range = skipAt(ranges, position);
    if (range) send?.("seek", { seconds: Math.min(range.end, Math.max(range.start, duration - 0.05)) });
  }, "button transport-skip");
  skip.hidden = true;
  const autoSkip = playerPreference("skips", "Автопропуск опенинга и эндинга");
  const autoNext = playerPreference("autoplay", "Следующая серия автоматически");
  const feedback = el("p", { class: "transport-error", role: "status" });
  const engine = el("p", { class: "transport-engine", role: "status", hidden: true });
  const preset = upscaleSelect(mode => setUpscale?.(mode));
  const sourceControls = el("input", { type: "checkbox" });
  const presetLabel = el("label", {}, "Anime4K", preset);
  const sourceLabel = el("label", { class: "setting-toggle" }, sourceControls, "Показывать меню источника");
  sourceControls.addEventListener("change", () => setSourceControls?.(sourceControls.checked));
  const menu = el("details", { class: "transport-menu" },
    el("summary", {}, "Настройки плеера"),
    el("div", { class: "transport-popover" },
      autoSkip.label, autoNext.label, presetLabel, sourceLabel));
  const timelineRow = el("div", { class: "transport-timeline" }, marks, timeline);
  const controls = el("div", { class: "transport" },
    timelineRow, el("div", { class: "transport-row" },
      play, cue, mute, volume, rate, el("div", { class: "transport-spacer" }),
      skip, engine, menu, fullscreen), feedback);
  const shell = el("div", { class: "player-shell", tabindex: "0", "aria-label": "Видеоплеер «Кадра»" },
    screen, controls);
  const mini = miniWindowControls(shell, () => {
    if (playing && !isGuest) send?.("pause");
  }, message => { feedback.textContent = message; }, signal);
  shell.prepend(mini.bar);
  shell.append(mini.resize);
  fullscreen.before(mini.enter);
  let send;
  let setUpscale;
  let setSourceControls;
  let duration = 0;
  let position = 0;
  const volumeKey = "kadr:player:volume";
  const storedVolume = Number(localStorage.getItem(volumeKey) ?? 1);
  let previousVolume = 1;
  let sourceMuted = false;
  let playing = false;
  let isGuest = false;
  let scrubbing = false;
  let ranges = [];

  timeline.addEventListener("input", () => {
    scrubbing = true;
    showClock(timeline.valueAsNumber);
  });
  timeline.addEventListener("change", () => {
    scrubbing = false;
    send?.("seek", { seconds: timeline.valueAsNumber });
  });
  timeline.addEventListener("blur", () => {
    scrubbing = false;
    showPosition(position);
  });
  volume.addEventListener("input", () => setVolume(volume.valueAsNumber));
  volume.addEventListener("change", rememberVolume);
  rate.addEventListener("change", () => send?.("speed", { speed: Number(rate.value) }));
  function updateFullscreenLabel() {
    const active = windowMode() === "fullscreen" || document.fullscreenElement === shell;
    fullscreen.setAttribute("aria-label", active ? "Выйти из полноэкранного режима" : "Полноэкранный режим");
  }
  document.addEventListener("fullscreenchange", updateFullscreenLabel, { signal });
  window.addEventListener("kadr-mini-state", updateFullscreenLabel, { signal });
  updateFullscreenLabel();
  shell.addEventListener("keydown", event => {
    if (event.target !== shell || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === "KeyF") fullscreen.click();
    else if (event.code === "KeyM") mute.click();
    else if (isGuest) return;
    else if (event.code === "Space" && windowMode() !== "mini") toggle();
    else if (send && duration && ["ArrowLeft", "ArrowRight"].includes(event.code)) {
      const seconds = position + (event.code === "ArrowLeft" ? -5 : 5);
      send("seek", { seconds: Math.max(0, Math.min(duration, seconds)) });
    } else return;
    event.preventDefault();
  });

  function toggle() {
    if (isGuest) return;
    if (send) send(playing ? "pause" : "play");
    else start();
  }

  function showClock(seconds) {
    cue.textContent = formatTime(seconds) + " / " + formatTime(duration);
    timeline.setAttribute("aria-valuetext", formatTime(seconds));
    timeline.style.setProperty("--progress", Math.min(100, duration ? 100 * seconds / duration : 0) + "%");
  }

  function showPosition(seconds) {
    position = Math.max(0, seconds);
    if (!scrubbing) {
      timeline.value = String(position);
      showClock(position);
    }
    const range = skipAt(ranges, position);
    skip.hidden = !range || isGuest;
    if (range && skip.textContent !== range.label) skip.textContent = range.label;
  }

  function showVolume(value) {
    if (!(value >= 0 && value <= 1)) return;
    if (value > 0) previousVolume = value;
    volume.value = String(value);
    mute.textContent = value ? "◖" : "×";
    mute.setAttribute("aria-label", value ? "Выключить звук" : "Включить звук");
  }

  function setVolume(value) {
    showVolume(value);
    if (value > 0 && sourceMuted) send?.("unmute");
    send?.("volume", { volume: value });
  }

  function rememberVolume() {
    localStorage.setItem(volumeKey, String(volume.valueAsNumber));
  }

  function refreshControls() {
    play.disabled = isGuest;
    timeline.disabled = isGuest || !duration;
    rate.disabled = isGuest || !duration;
    volume.disabled = !duration;
    mute.disabled = !duration;
    autoSkip.input.disabled = isGuest;
    autoNext.input.disabled = isGuest;
  }

  function setPlaying(value) {
    playing = value;
    play.textContent = value ? "Ⅱ" : "▶";
    play.setAttribute("aria-label", value ? "Пауза" : "Воспроизвести");
  }

  showVolume(storedVolume);
  refreshControls();

  return {
    shell, autoSkip, autoNext,
    configure(video, adapter) {
      const supported = supportsTransport(video);
      const kodik = isKodik(video);
      rate.hidden = presetLabel.hidden = sourceLabel.hidden = !kodik;
      controls.hidden = !supported;
      shell.classList.toggle("player-shell--embedded", !supported);
      send = adapter?.command;
      setUpscale = adapter?.upscale;
      setSourceControls = adapter?.sourceControls;
      setPlaying(false);
      duration = 0;
      ranges = [];
      scrubbing = false;
      timeline.max = "1";
      marks.replaceChildren();
      rate.value = "1";
      engine.hidden = true;
      feedback.textContent = "";
      showPosition(0);
      refreshControls();
      if (setSourceControls) setSourceControls(sourceControls.checked);
    },
    setDuration(seconds, videoSkips) {
      const firstMetadata = !duration;
      duration = seconds;
      if (firstMetadata) setVolume(volume.valueAsNumber);
      ranges = skipRanges(videoSkips, duration);
      timeline.max = String(Math.max(1, duration));
      marks.replaceChildren(...ranges.map(range => {
        const mark = el("span", { class: "transport-mark transport-mark--" + range.kind });
        mark.style.left = (100 * range.start / duration) + "%";
        mark.style.width = (100 * (range.end - range.start) / duration) + "%";
        return mark;
      }));
      showPosition(position);
      refreshControls();
    },
    setGuest(value) {
      isGuest = value;
      showPosition(position);
      refreshControls();
    },
    setPlaying, showPosition,
    setSpeed(value) {
      rate.value = rates.includes(value) ? String(value) : "1";
    },
    setVolumeFromSource(value, muted) {
      sourceMuted = muted;
      if (muted && value > 0 && value <= 1) previousVolume = value;
      showVolume(muted ? 0 : value);
    },
    reportGpu(status) {
      engine.textContent = status ?? "";
      engine.hidden = !status;
    },
  };
}

function icon(text, label, handle) {
  const button = action(text, handle, "transport-icon");
  button.setAttribute("aria-label", label);
  return button;
}

function formatTime(seconds) {
  const total = Math.floor(Math.max(0, seconds));
  const clock = [Math.floor(total / 60) % 60, total % 60];
  const hours = Math.floor(total / 3600);
  if (hours) return [hours, ...clock.map(value => String(value).padStart(2, "0"))].join(":");
  return clock[0] + ":" + String(clock[1]).padStart(2, "0");
}
