import { skipAt, skipRanges } from "./skip-ranges.js";

export function isKodik(video) {
  return video?.provider === "Kodik";
}

export function listenToKodik(frame, video, signal, options) {
  const origin = new URL(video.url).origin;
  let resume = options.position;
  let duration = 0;
  let ranges = [];
  let requestedPlay = false;
  const skipped = new Set();

  function send(method, args = {}) {
    frame.contentWindow?.postMessage({ key: "kodik_player_api", value: { method, ...args } }, origin);
  }

  if (options.autoplay) {
    frame.addEventListener("load", () => {
      if (!requestedPlay) send("play");
    }, { once: true, signal });
  }

  window.addEventListener("message", event => {
    if (!frame.isConnected || event.source !== frame.contentWindow || event.origin !== origin) return;
    const { key, value } = event.data ?? {};

    if (key === "player-rendered" && options.autoplay && !requestedPlay) {
      requestedPlay = true;
      send("play");
    }
    if (key === "kodik_player_duration_update" && Number.isFinite(value) && value > 0) {
      duration = value;
      ranges = skipRanges(video.skips, duration);
      options.duration(duration);
    }
    if (key === "kodik_player_play") {
      requestedPlay = true;
      options.playing(true);
    }
    if (key === "kodik_player_pause") options.playing(false);
    if (key === "kodik_player_volume_change") {
      const volume = value?.volume ?? value;
      if (Number.isFinite(volume)) options.volume(volume, value?.muted === true);
    }
    if (key === "kodik_player_speed_change") {
      const speed = value?.speed ?? value;
      if (Number.isFinite(speed) && speed >= 0.25 && speed <= 2) options.speed(speed);
    }
    if (key === "kodik_player_video_ended") options.ended();
    if (key !== "kodik_player_time_update" && key !== "kodik_player_seek") return;

    const time = value?.time ?? value;
    const seconds = Number.isFinite(time) ? Math.max(0, time) : null;
    if (seconds === null) return;
    const tick = key === "kodik_player_time_update";
    if (tick && resume > 0) {
      const position = duration ? Math.min(resume, Math.max(0, duration - 2)) : resume;
      resume = 0;
      if (Math.abs(position - seconds) > 2) {
        send("seek", { seconds: position });
        return;
      }
    }

    options.updated(seconds, !tick);
    if (!tick || !options.skipEnabled()) return;
    const range = skipAt(ranges, seconds, skipped);
    if (range) {
      skipped.add(range.kind);
      const reachesEnd = range.kind === "ending" && range.end >= duration - 0.1;
      if (reachesEnd && options.finishCredits?.()) return;
      send("seek", { seconds: reachesEnd ? Math.max(range.start, duration - 0.05) : range.end });
    }
  }, { signal });

  return (method, args) => {
    if (method === "seek") resume = 0;
    send(method, args);
  };
}
