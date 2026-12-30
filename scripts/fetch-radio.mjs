// radio.json に書いた番組の RSS を読み、data/radio.js に保存する。実行: npm run radio
// 音声ファイルは写さない。番組が RSS で配っている音声の場所（URL）だけを持つ。
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("..", import.meta.url);
const OUT = new URL("data/radio.js", root);
const config = JSON.parse(await readFile(new URL("radio.json", root), "utf8"));

// 読めなかった番組は、前に保存した分をそのまま使う
const old = await readFile(OUT, "utf8")
  .then((s) => JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)))
  .catch(() => ({ shows: [] }));

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) =>
  e[0] !== "#" ? ENTITIES[e] ?? all
    : String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  if (!m) return "";
  const cdata = m[1].match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  return (cdata ? cdata[1] : decode(m[1])).replace(/[\u2060\u200b]/g, "").trim();
}
// "1351"（秒）・"21:11"・"00:21:11" のどれでも秒にする
const seconds = (s) => s.split(":").reduce((n, x) => n * 60 + (Number(x) || 0), 0);

const shows = [];
for (const show of config.shows) {
  try {
    const res = await fetch(show.rss, { signal: AbortSignal.timeout(40000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const skip = show.skip && new RegExp(show.skip, "i");
    const episodes = (xml.match(/<item[\s>][\s\S]*?<\/item>/g) ?? []).map((item) => {
      // BBC は http の場所を配っているが、https でも同じ音声が開ける
      const url = decode(item.match(/<enclosure[^>]*\surl="([^"]+)"/)?.[1] ?? "")
        .replace(/^http:\/\/open\.live\.bbc\.co\.uk\//, "https://open.live.bbc.co.uk/").replace("/proto/http/", "/proto/https/");
      return {
        id: `${show.id}:${tag(item, "guid") || url}`,
        title: decode(tag(item, "title")).replace(show.trim ? new RegExp(show.trim) : /$^/, "").trim(),
        url,
        date: new Date(tag(item, "pubDate")).toISOString(),
        duration: seconds(tag(item, "itunes:duration")),
      };
    }).filter((e) => e.url.startsWith("https://") && e.duration >= (show.minDuration ?? 0) && !(skip && skip.test(e.title)))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, show.limit ?? 30);
    if (!episodes.length) throw new Error("0本でした");
    shows.push({ id: show.id, name: show.name, lang: show.lang, group: show.group, note: show.note, art: show.art, link: decode(xml.match(/<link>([^<]+)<\/link>/)?.[1] ?? ""), episodes });
    console.log(`✔ ${show.name}: ${episodes.length}本`);
  } catch (e) {
    const before = old.shows.find((s) => s.id === show.id);
    if (before) shows.push(before);
    console.warn(`△ ${show.name}: ${e.message}（${before ? "前の分を使います" : "今回はなし"}）`);
  }
}
if (!shows.length) throw new Error("1つも読めませんでした");
await writeFile(OUT, `// npm run radio で自動生成（手で編集しない）\nwindow.RADIO_DATA = ${JSON.stringify({ fetchedAt: new Date().toISOString(), groups: config.groups, shows }, null, 1)};\n`);
