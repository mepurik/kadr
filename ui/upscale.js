import { upscaleMode } from "./personalization.js";

export function setupUpscale(frame, source, report, signal) {
  let mode = upscaleMode();
  const url = new URL(source);
  const supported = /^(?:[a-z0-9-]+\.)*kodikplayer\.com$/i.test(url.hostname);
  let nativeControls = true;

  function apply() {
    frame.contentWindow?.postMessage({ kadrUpscale: mode, kadrSourceControls: nativeControls }, url.origin);
  }
  if (supported) {
    frame.addEventListener("load", apply, { signal });
    window.addEventListener("message", event => {
      if (event.origin !== url.origin || event.source !== frame.contentWindow || event.data?.mode !== mode || mode === "off") return;
      if (event.data.kadrGpu === "active") report("Anime4K");
      if (event.data.kadrGpu === "unavailable") report("Anime4K недоступен");
      if (event.data.kadrGpu === "waiting") report("Anime4K готовится");
    }, { signal });
    apply();
  }
  return {
    upscale(value) {
      if (mode === value) return;
      mode = value;
      report(mode !== "off" ? supported ? "Anime4K готовится" : "Anime4K недоступен" : null);
      if (supported) apply();
    },
    sourceControls(visible) {
      nativeControls = visible;
      if (supported) apply();
    },
  };
}
