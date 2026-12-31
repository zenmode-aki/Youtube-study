// 動画プレイヤーの部品の「いまの版」を調べて、data/yt-api.js に書く。
// Mac で youtube.com をふさいでも見られるように、部品は youtube-nocookie.com から読む。
import { writeFile } from "node:fs/promises";
const src = await (await fetch("https://www.youtube.com/iframe_api")).text();
const path = src.replaceAll("\\/", "/").match(/\/s\/player\/[\w./-]+\/www-widgetapi\.js/)?.[0];
if (!path) throw new Error("部品の場所が読めませんでした");
const url = "https://www.youtube-nocookie.com" + path;
const res = await fetch(url);
if (!res.ok || !(res.headers.get("content-type") || "").includes("javascript")) throw new Error("部品が開けません: " + url);
await writeFile(new URL("../data/yt-api.js", import.meta.url), `// npm run ytapi で自動生成（手で編集しない）
(() => {
  if (window.YT?.loading) return;
  const waiting = [];
  window.YT = { loading: 1, loaded: 0, ready: (f) => (YT.loaded ? f() : waiting.push(f)) };
  window.YTConfig = { host: "https://www.youtube-nocookie.com" };
  window.onYTReady = () => { YT.loaded = 1; for (const f of waiting) { try { f(); } catch {} } };
  const s = document.createElement("script");
  s.id = "www-widgetapi-script";
  s.src = ${JSON.stringify(url)};
  s.async = true;
  document.head.append(s);
})();
`);
console.log("保存しました: data/yt-api.js", url);
