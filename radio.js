// 寝る前ラジオ：番組が RSS で配っている音声を <audio> で流す。
// YouTube の埋め込みとちがい、スマホの画面を消しても音が続く。
const $ = (id) => document.getElementById(id);
const audio = $("audio");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const shows = window.RADIO_DATA.shows;
const all = shows.flatMap((s) => s.episodes.map((e) => ({ ...e, show: s })));
const prefs = { show: "kensuu", min: 60, last: "", ...load("radio:prefs", {}) };
if (prefs.show !== "all" && !shows.some((s) => s.id === prefs.show)) prefs.show = "all";
const pos = load("radio:pos", {});     // 回ごとの「どこまで聞いたか」（秒）
const heard = new Set(load("radio:heard", []));

const TIMERS = [30, 60, 90, 0];        // 分。0 は止めない
const FADE = 60;                       // 最後の60秒で、音を少しずつ小さくする
let shown = 15;
let current = null;
let loadedId = "";
let endAt = 0;                         // 止める時刻。0 は止めない
let errors = 0;
let lastSave = 0;

function clock(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function episodes() {
  return all.filter((e) => prefs.show === "all" || e.show.id === prefs.show).sort((a, b) => b.date.localeCompare(a.date));
}
// まだ聞いていない、いちばん新しい回。全部聞いていたら、いちばん新しい回
const pick = (list) => list.find((e) => !heard.has(e.id) && e !== current) ?? list.find((e) => e !== current) ?? list[0];

function chips(box, items, selected, onPick) {
  box.replaceChildren(...items.map(([value, label]) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.setAttribute("aria-pressed", String(value === selected));
    b.addEventListener("click", () => onPick(value));
    return b;
  }));
}

function renderTimers() {
  chips($("timers"), TIMERS.map((m) => [m, m ? `${m}分` : "止めない"]), prefs.min, (m) => {
    prefs.min = m;
    save("radio:prefs", prefs);
    if (!audio.paused) startTimer();
    renderTimers();
    renderStatus();
  });
}
function startTimer() {
  endAt = prefs.min ? Date.now() + prefs.min * 60e3 : 0;
  audio.volume = 1;
}

function renderShows() {
  chips($("shows"), [["all", "ぜんぶ"], ...shows.map((s) => [s.id, s.name])], prefs.show, (id) => {
    prefs.show = id;
    shown = 15;
    save("radio:prefs", prefs);
    if (audio.paused) setCurrent(pick(episodes()));
    renderShows();
    renderList();
  });
  const s = shows.find((x) => x.id === prefs.show);
  $("showNote").replaceChildren();
  if (!s) return;
  $("showNote").append(`${s.by}さん：${s.note} `);
  if (/^https?:/.test(s.link)) {
    const a = Object.assign(document.createElement("a"), { href: s.link, target: "_blank", rel: "noopener noreferrer", textContent: "番組のページ" });
    $("showNote").append(a);
  }
}

function renderList() {
  const list = episodes();
  $("list").replaceChildren(...list.slice(0, shown).map((e) => {
    const li = document.createElement("li");
    li.classList.toggle("current", e === current);
    li.classList.toggle("heard", heard.has(e.id));
    const b = document.createElement("button");
    const title = document.createElement("b");
    title.textContent = e.title;
    const meta = document.createElement("span");
    const d = new Date(e.date);
    meta.textContent = [e.show.name, `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`, `${Math.round(e.duration / 60)}分`,
      heard.has(e.id) ? "聞いた" : pos[e.id] > 30 ? `${clock(pos[e.id])}から` : ""].filter(Boolean).join("・");
    b.append(title, meta);
    b.addEventListener("click", () => { setCurrent(e); play(); scrollTo({ top: 0, behavior: "smooth" }); });
    li.append(b);
    return li;
  }));
  $("more").hidden = list.length <= shown;
}

function setCurrent(e) {
  if (current && !audio.paused) savePos(true);
  current = e;
  $("nowShow").textContent = e.show.name;
  $("nowTitle").textContent = e.title;
  $("dur").textContent = clock(e.duration);
  $("cur").textContent = clock(pos[e.id]);
  $("seek").value = e.duration ? ((pos[e.id] || 0) / e.duration) * 100 : 0;
  prefs.last = e.id;
  save("radio:prefs", prefs);
  renderList();
}

function savePos(force) {
  if (!current || loadedId !== current.id || (!force && Date.now() - lastSave < 5000)) return;
  lastSave = Date.now();
  pos[current.id] = Math.floor(audio.currentTime);
  save("radio:pos", pos);
}

async function play() {
  if (loadedId !== current.id) {
    loadedId = current.id;
    audio.src = current.url;
    const from = pos[current.id] || 0;
    if (from > 5) audio.addEventListener("loadedmetadata", () => { audio.currentTime = from; }, { once: true });
  }
  if (!endAt || Date.now() >= endAt) startTimer();
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: current.show.name, album: "寝る前ラジオ" });
  }
  try {
    await audio.play();
  } catch (e) {
    if (e.name === "NotAllowedError") $("status").textContent = "もう一度「流す」を押してください。";
  }
}
function pause() { savePos(true); audio.pause(); }
function next() {
  setCurrent(pick(episodes()));
  play();
}

function renderStatus() {
  if (audio.paused) return;
  $("status").textContent = endAt ? `あと ${clock((endAt - Date.now()) / 1000)} で止まります` : "ずっと流します";
}

// 画面が消えている間も、音が流れていれば timeupdate は届く。だから時間の確認はここでする
function tick() {
  if (audio.paused) return;
  const total = audio.duration || current.duration;
  $("cur").textContent = clock(audio.currentTime);
  if (document.activeElement !== $("seek") || !$("seek").matches(":active")) $("seek").value = (audio.currentTime / total) * 100;
  savePos(false);
  if (endAt) {
    const left = (endAt - Date.now()) / 1000;
    if (left <= 0) {
      pause();
      endAt = 0;
      audio.volume = 1;
      $("status").textContent = "おやすみなさい 🌙";
      return;
    }
    audio.volume = Math.min(1, left / FADE);
  }
  renderStatus();
}

audio.addEventListener("timeupdate", tick);
audio.addEventListener("playing", () => { errors = 0; $("play").textContent = "止める"; renderStatus(); });
audio.addEventListener("pause", () => { $("play").textContent = "流す"; if (endAt) $("status").textContent = ""; });
audio.addEventListener("loadedmetadata", () => { $("dur").textContent = clock(audio.duration); });
audio.addEventListener("ended", () => {
  heard.add(current.id);
  save("radio:heard", [...heard]);
  delete pos[current.id];
  loadedId = "";
  save("radio:pos", pos);
  if (endAt && Date.now() >= endAt) return;
  next();
});
audio.addEventListener("error", () => {
  loadedId = "";
  // 1つだめなら次へ。3つ続いたら、通信がおかしいとみて止める
  if (++errors < 3) next();
  else { errors = 0; $("play").textContent = "流す"; $("status").textContent = "音声を読みこめませんでした。通信を確かめてください。"; }
});

$("play").addEventListener("click", () => (audio.paused ? play() : pause()));
$("back15").addEventListener("click", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
$("skip").addEventListener("click", next);
$("seek").addEventListener("change", () => {
  const to = ($("seek").value / 100) * (audio.duration || current.duration);
  if (loadedId === current.id) audio.currentTime = to;
  else { pos[current.id] = Math.floor(to); $("cur").textContent = clock(to); }
});
$("more").addEventListener("click", () => { shown += 30; renderList(); });
addEventListener("pagehide", () => savePos(true));

// ロック画面・イヤホンのボタン
if ("mediaSession" in navigator) {
  const on = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch {} };
  on("play", play);
  on("pause", pause);
  on("nexttrack", next);
  on("seekbackward", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
  on("seekforward", () => { audio.currentTime += 30; });
}

const last = all.find((e) => e.id === prefs.last);
setCurrent(last && !heard.has(last.id) ? last : pick(episodes()));
renderTimers();
renderShows();
renderList();
