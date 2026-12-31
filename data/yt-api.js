// npm run ytapi で自動生成（手で編集しない）
(() => {
  if (window.YT?.loading) return;
  const waiting = [];
  window.YT = { loading: 1, loaded: 0, ready: (f) => (YT.loaded ? f() : waiting.push(f)) };
  window.YTConfig = { host: "https://www.youtube-nocookie.com" };
  window.onYTReady = () => { YT.loaded = 1; for (const f of waiting) { try { f(); } catch {} } };
  const s = document.createElement("script");
  s.id = "www-widgetapi-script";
  s.src = "https://www.youtube-nocookie.com/s/player/e03ac44d/www-widgetapi.vflset/www-widgetapi.js";
  s.async = true;
  document.head.append(s);
})();
