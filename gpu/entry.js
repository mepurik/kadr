import { presets, renderVideo } from "./renderer.js";

const appOrigin = "https://kadr.localhost";

if (window !== window.parent && /^(?:[a-z0-9-]+\.)*kodikplayer\.com$/i.test(location.hostname)) {
  activate();
}

function activate() {
  let requested = "off";
  let job;
  let observer;
  let pending;
  let currentVideo;
  let currentSize;
  let retryAfterError = false;
  const chrome = new CSSStyleSheet();
  chrome.replaceSync(".fp-controls:not(.creative-player *) { display: none !important; }");

  function report(status) {
    window.parent.postMessage({ kadrGpu: status, mode: requested }, appOrigin);
  }

  window.addEventListener("message", event => {
    if (event.origin !== appOrigin || event.source !== window.parent) return;
    const sourceControls = event.data?.kadrSourceControls;
    if (typeof sourceControls === "boolean") {
      const styles = document.adoptedStyleSheets;
      if (sourceControls && styles.includes(chrome)) {
        document.adoptedStyleSheets = styles.filter(sheet => sheet !== chrome);
      } else if (!sourceControls && !styles.includes(chrome)) {
        document.adoptedStyleSheets = [...styles, chrome];
      }
    }
    const mode = event.data?.kadrUpscale;
    if (mode !== "off" && !Object.hasOwn(presets, mode)) return;
    if (requested === mode && !retryAfterError) return;
    requested = mode;
    reset();
    if (mode === "off") return;
    retryAfterError = false;
    report("waiting");
    observer = new MutationObserver(queueUpdate);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("playing", queueUpdate, true);
    document.addEventListener("loadeddata", queueUpdate, true);
    document.addEventListener("resize", queueUpdate, true);
    document.addEventListener("emptied", queueUpdate, true);
    queueUpdate();
  });

  function queueUpdate() {
    if (pending) return;
    pending = setTimeout(() => { pending = null; update(); }, 120);
  }

  function reset() {
    observer?.disconnect();
    document.removeEventListener("playing", queueUpdate, true);
    document.removeEventListener("loadeddata", queueUpdate, true);
    document.removeEventListener("resize", queueUpdate, true);
    document.removeEventListener("emptied", queueUpdate, true);
    clearTimeout(pending);
    pending = null;
    job?.abort();
    job = null;
    currentVideo = null;
    currentSize = null;
  }

  async function update() {
    if (requested === "off" || retryAfterError) return;
    const video = [...document.querySelectorAll("video")]
      .filter(video => video.readyState >= 2 && video.videoWidth && video.getBoundingClientRect().width > 0)
      .sort((a, b) => Number(a.paused) - Number(b.paused) || b.videoWidth - a.videoWidth)[0];
    const size = video && video.videoWidth + ":" + video.videoHeight;
    if (video === currentVideo && size === currentSize) return;
    job?.abort();
    currentVideo = video;
    currentSize = size;
    if (!video?.parentElement) return;
    job = new AbortController();
    const { signal } = job;
    const canvas = document.createElement("canvas");
    canvas.dataset.kadrAnime4k = requested;
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
      position: "fixed", zIndex: "1", pointerEvents: "none", visibility: "hidden", margin: "0", padding: "0",
    });
    video.after(canvas);

    function align() {
      const area = video.getBoundingClientRect();
      const aspect = video.videoWidth / video.videoHeight;
      const width = Math.min(area.width, area.height * aspect);
      const height = width / aspect;
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      canvas.style.left = area.left + (area.width - width) / 2 + "px";
      canvas.style.top = area.top + (area.height - height) / 2 + "px";
    }

    let renderer;
    let callback;
    const layout = new ResizeObserver(align);
    layout.observe(video);
    window.addEventListener("resize", align, { signal });
    document.addEventListener("fullscreenchange", align, { signal });
    signal.addEventListener("abort", () => {
      if (callback) video.cancelVideoFrameCallback(callback);
      layout.disconnect();
      renderer?.close();
      canvas.remove();
    }, { once: true });

    function failed() {
      if (signal.aborted) return;
      retryAfterError = true;
      job.abort();
      report("unavailable");
    }

    function drawFrame() {
      if (signal.aborted) return;
      try {
        if (video.readyState >= 2) renderer.draw();
        callback = video.requestVideoFrameCallback(drawFrame);
      } catch {
        failed();
      }
    }

    try {
      align();
      renderer = await renderVideo(video, canvas, requested, signal);
      if (signal.aborted) { renderer.close(); return; }
      renderer.lost.then(failed);
      canvas.style.visibility = "visible";
      callback = video.requestVideoFrameCallback(drawFrame);
      report("active");
    } catch {
      failed();
    }
  }
}
