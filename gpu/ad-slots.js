(() => {
  if (window === window.parent || location.protocol !== "https:") return;
  const rules = new CSSStyleSheet();
  rules.replaceSync(`
    .adsbygoogle, ins[data-ad-client], [id^="div-gpt-ad-"], [id^="yandex_rtb_"] {
      display: none !important;
    }
  `);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, rules];
})();
