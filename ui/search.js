import { api, el, route, titleRoute } from "./view.js";

const historyKey = "kadr:searches";
const limit = 6;

export function setupSearch(form) {
  const input = form.elements.q;
  const list = form.querySelector("#search-options");
  let items = [];
  let active = -1;
  let timer;
  let pending;

  input.addEventListener("focus", refresh);
  input.addEventListener("input", event => {
    if (!event.isComposing) refresh();
  });
  input.addEventListener("compositionend", refresh);
  input.addEventListener("blur", close);
  list.addEventListener("mousedown", event => event.preventDefault());
  list.addEventListener("click", event => {
    const row = event.target.closest("[role=option]");
    if (row) choose(items[Number(row.dataset.index)]);
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    choose({ name: input.value.trim() });
  });

  input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape" && (!list.hidden || pending || timer)) {
      event.preventDefault();
      close();
    } else if (event.key === "Enter" && active !== -1) {
      event.preventDefault();
      choose(items[active]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) {
        if (!timer && !pending) refresh();
      } else {
        const index = event.key === "ArrowDown"
          ? (active + 1) % items.length
          : active <= 0 ? items.length - 1 : active - 1;
        highlight(index);
      }
    }
  });

  function refresh() {
    close();
    const query = input.value.trim();
    if (!query) {
      show(history().map(name => ({ name })), "Недавние запросы");
      return;
    }
    if ([...query].length < 2) return;

    timer = setTimeout(async () => {
      timer = undefined;
      const request = new AbortController();
      pending = request;
      try {
        const params = new URLSearchParams({ q: query, preview: "1" });
        const page = await api("search?" + params, request.signal);
        if (!request.signal.aborted && document.activeElement === input && input.value.trim() === query) {
          show(page.titles, "Тайтлы");
        }
      } catch {
        // The user can submit a full search if suggestions are unavailable.
      } finally {
        if (pending === request) pending = undefined;
      }
    }, 220);
  }

  function show(results, label) {
    if (!results.length) return;
    items = results;
    list.setAttribute("aria-label", label);
    list.replaceChildren(...items.map((item, index) => {
      const row = el("div", {
        id: "search-option-" + index, role: "option", "aria-selected": "false",
        class: "search-option", "data-index": index, title: item.name,
      });
      const image = item.poster ? el("img", { src: item.poster, alt: "" }) : null;
      image?.addEventListener("error", () => { image.hidden = true; }, { once: true });
      row.append(el("span", { class: "suggestion-icon", "aria-hidden": "true" }, image ?? (item.slug ? "⌕" : "↶")),
        el("span", { class: "suggestion-text" }, el("span", { class: "suggestion-name" }, item.name),
          item.year ? el("small", {}, String(item.year)) : null));
      return row;
    }));
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  function highlight(index) {
    list.children[active]?.setAttribute("aria-selected", "false");
    active = index;
    const row = list.children[index];
    row.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  }

  function close() {
    clearTimeout(timer);
    timer = undefined;
    pending?.abort();
    pending = undefined;
    active = -1;
    items = [];
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function choose(item) {
    if (!item?.name) return;
    if (!item.slug || item.name.length <= input.maxLength) {
      const unique = history().filter(name => name.toLocaleLowerCase("ru") !== item.name.toLocaleLowerCase("ru"));
      localStorage.setItem(historyKey, JSON.stringify([item.name, ...unique].slice(0, limit)));
    }
    input.value = item.name.slice(0, input.maxLength);
    close();
    location.hash = item.slug ? titleRoute(item) : route("search", { q: item.name });
  }
}

function history() {
  try {
    const items = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
    return Array.isArray(items) ? items.filter(item => typeof item === "string" && item.trim()).slice(0, limit) : [];
  } catch {
    return [];
  }
}
