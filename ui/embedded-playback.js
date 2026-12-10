import { skipAt, skipRanges } from "./skip-ranges.js";

export function isKodik(video) {
  return video?.provider === "Kodik";
}

function isCvh(video) {
  if (video?.provider !== "CVH") return false;
  const url = new URL(video.url);
  return ["ru.yummyani.me", "old.yummyani.me", "old.yummy-ani.me"].includes(url.hostname)
    && url.pathname === "/iframeCVH.html";
}

export function supportsTransport(video) {
  return isKodik(video) || isCvh(video);
}

export function listenToPlayback(frame, video, signal, options) {
  const cvh = isCvh(video);
  const origin = new URL(video.url).origin;
  let resume = options.position;
  let duration = 0;
  let ranges = [];
  let requestedPlay = false;
  let awaitingPlay = false;
  const skipped = new Set();

  function send(method, args = {}) {
    const command = { method, ...args };
    if (cvh && !["play", "pause", "seek", "volume"].includes(method)) return;
    if (cvh && method === "play") awaitingPlay = true;
    if (cvh && method === "pause") {
      awaitingPlay = false;
      options.playing(false);
    }
    frame.contentWindow?.postMessage(cvh ? command : { key: "kodik_player_api", value: command }, origin);
  }

  if (options.autoplay) {
    frame.addEventListener("load", () => {
      if (!requestedPlay) send("play");
    }, { once: true, signal });
  }

  window.addEventListener("message", event => {
    if (!frame.isConnected || event.source !== frame.contentWindow || event.origin !== origin) return;
    const { key, value } = event.data ?? {};
    if (typeof key !== "string") return;
    const prefix = cvh ? "player_" : "kodik_player_";
    const type = key.startsWith(prefix) ? key.slice(prefix.length) : "";

    if (key === "player-rendered" && options.autoplay && !requestedPlay) {
      requestedPlay = true;
      send("play");
    }
    if (type === "duration_update" && Number.isFinite(value) && value > 0) {
      if (cvh && options.autoplay && !requestedPlay) {
        requestedPlay = true;
        send("play");
      }
      if (value === duration) return;
      duration = value;
      ranges = skipRanges(video.skips, duration);
      options.duration(duration);
    }
    if (type === "play" || (cvh && type === "video_started")) {
      awaitingPlay = false;
      requestedPlay = true;
      options.playing(true);
    }
    if (type === "pause") {
      awaitingPlay = false;
      options.playing(false);
    }
    if (type === "volume_change") {
      const volume = value?.volume ?? value;
      if (Number.isFinite(volume)) options.volume(volume, value?.muted === true);
    }
    if (type === "speed_change") {
      const speed = value?.speed ?? value;
      if (Number.isFinite(speed) && speed >= 0.25 && speed <= 2) options.speed(speed);
    }
    if (type === "video_ended") options.ended();
    if (type !== "time_update" && type !== "seek") return;

    const time = value?.time ?? value;
    const seconds = Number.isFinite(time) ? Math.max(0, time) : null;
    if (seconds === null) return;
    const tick = type === "time_update";
    if (cvh && tick && awaitingPlay) {
      awaitingPlay = false;
      options.playing(true);
    }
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
