// 寝る前ラジオ：番組が RSS で配っている音声を <audio> で流す。
// YouTube の埋め込みとちがい、スマホの画面を消しても音が続く。
const $ = (id) => document.getElementById(id);
const audio = $("audio");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const shows = window.RADIO_DATA.shows;
const all = shows.flatMap((s) => s.episodes.map((e) => ({ ...e, show: s })));
const prefs = { lang: "ja", show: "all", min: 60, last: "", ...load("radio:prefs", {}) };
prefs.speed = { ja: 1, en: 1, ...prefs.speed }; // 速さは、日本語と英語で別々におぼえる
if (prefs.show !== "all" && !shows.some((s) => s.id === prefs.show && s.lang === prefs.lang)) prefs.show = "all";
const pos = load("radio:pos", {});     // 回ごとの「どこまで聞いたか」（秒）
const heard = new Set(load("radio:heard", []));

const TO_END = -1;                     // この回が終わったら止める
const TIMERS = [15, 30, 60, 90, TO_END, 0]; // 分。0 は止めない
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const FADE = 60;                       // 最後の60秒で、音を少しずつ小さくする
let shown = 12;
let current = null;
let loadedId = "";
let endAt = 0;                         // 止める時刻。0 は止めない
let errors = 0;
let lastSave = 0;
let seeking = false;
const shelfScroll = {};                // 棚をどこまで横に動かしたか

function clock(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function episodes() {
  return all.filter((e) => e.show.lang === prefs.lang && (prefs.show === "all" || e.show.id === prefs.show)).sort((a, b) => b.date.localeCompare(a.date));
}
// 次に流す回。まだ聞いていない回の中から、新しい順（ランダムがオンなら、ばらばら）に選ぶ
function pick(list) {
  const others = list.filter((e) => e !== current);
  const fresh = others.filter((e) => !heard.has(e.id));
  const from = fresh.length ? fresh : others.length ? others : list;
  return from[prefs.shuffle ? Math.floor(Math.random() * from.length) : 0];
}

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
// 1つだけ選ぶボタンの組。矢印キーでも選べる
function choices(box, items, selected, onPick) {
  const hadFocus = box.contains(document.activeElement);
  const nodes = items.map(([value, ...content]) => {
    const b = el("button", { type: "button", tabIndex: value === selected ? 0 : -1 }, ...content);
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(value === selected));
    b.addEventListener("click", () => onPick(value));
    return b;
  });
  box.replaceChildren(...nodes);
  box.onkeydown = (ev) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    const at = items.findIndex(([v]) => v === selected);
    onPick(items[(at + step + items.length) % items.length][0]);
  };
  if (hadFocus) nodes.find((n) => n.tabIndex === 0)?.focus();
}

const hhmm = (t) => new Date(t).toLocaleTimeString("ja-JP", { hour: "numeric", minute: "2-digit" });
function renderTimers() {
  choices($("timers"), TIMERS.map((m) => {
    const [big, small] = m > 0 ? [`${m}分`, `${hhmm(Date.now() + m * 60e3)}まで`] : m === TO_END ? ["この回", "終わったら止まる"] : ["オフ", "ずっと流す"];
    return [m, el("b", { textContent: big }), el("span", { textContent: small })];
  }), prefs.min, (m) => {
    prefs.min = m;
    save("radio:prefs", prefs);
    startTimer();
    if (audio.paused) endAt = 0;
    renderTimers();
    renderStatus();
  });
}
function startTimer() {
  endAt = prefs.min > 0 ? Date.now() + prefs.min * 60e3 : 0;
  audio.volume = 1;
}
function renderStatus() {
  const m = prefs.min;
  const left = endAt ? Math.max(0, (endAt - Date.now()) / 1000) : 0;
  $("timerOut").textContent = m === TO_END ? "この回の終わりで止まる" : !m ? "止まりません"
    : left && !audio.paused ? `あと ${clock(left)}` : `流してから${m}分で止まる`;
  $("timerBar").parentElement.hidden = m <= 0;
  $("timerBar").style.transform = `scaleX(${left && m > 0 ? left / (m * 60) : 1})`;
}

function applySpeed() {
  const v = prefs.speed[current.show.lang];
  audio.defaultPlaybackRate = v; // 次の回を読みこんでも、速さがもどらないように
  audio.playbackRate = v;
  $("speedOut").textContent = `${current.show.lang === "en" ? "英語" : "日本語"}は ${v}倍`;
  choices($("speeds"), SPEEDS.map((x) => [x, `${x}×`]), v, (x) => {
    prefs.speed[current.show.lang] = x;
    save("radio:prefs", prefs);
    applySpeed();
  });
}

function pickLibrary(change) {
  Object.assign(prefs, change);
  shown = 12;
  save("radio:prefs", prefs);
  if (audio.paused) setCurrent(pick(episodes()));
  renderShows();
  renderList();
}
function renderShows() {
  choices($("langs"), [["ja", "日本語"], ["en", "英語"]], prefs.lang, (lang) => pickLibrary({ lang, show: "all" }));
  // 選んでいる番組をもう一度押すと、ぜんぶの番組にもどる
  choices($("shows"), shows.filter((s) => s.lang === prefs.lang).map((s) => [s.id,
    el("img", { src: s.art, alt: "", width: 120, height: 120, loading: "lazy" }),
    el("b", { textContent: s.name }),
  ]), prefs.show, (id) => pickLibrary({ show: id === prefs.show ? "all" : id }));
  // テーマごとの棚に分ける
  const shelves = new Map();
  shows.filter((s) => s.lang === prefs.lang).forEach((s, i) => {
    if (!shelves.has(s.group)) shelves.set(s.group, []);
    shelves.get(s.group).push($("shows").children[i]);
  });
  $("shows").replaceChildren(...[...shelves].map(([g, nodes]) => {
    const shelf = el("div", { className: "shelf" }, ...nodes);
    shelf.dataset.group = g;
    return el("div", {}, el("h4", { textContent: window.RADIO_DATA.groups[g] }), shelf);
  }));
  document.querySelectorAll(".shelf").forEach((n) => { n.scrollLeft = shelfScroll[n.dataset.group] || 0; n.addEventListener("scroll", () => { shelfScroll[n.dataset.group] = n.scrollLeft; }, { passive: true }); });
  const chosen = shows.find((s) => s.id === prefs.show);
  $("showNote").textContent = chosen ? `${chosen.name}：${chosen.note}` : "番組をえらばないと、ぜんぶの番組を新しい順に流します";
  if (prefs.show === "all") $("shows").querySelector("button").tabIndex = 0;
}

function renderList() {
  const list = episodes();
  $("list").replaceChildren(...list.slice(0, shown).map((e) => {
    const d = new Date(e.date);
    const at = pos[e.id] > 30 ? `${clock(pos[e.id])}から続き` : "";
    const b = el("button", { type: "button" },
      el("b", { textContent: e.title }),
      el("span", { className: "len", textContent: e.duration >= 3600 ? `${Math.floor(e.duration / 3600)}時間${Math.round(e.duration / 60) % 60}分` : `${Math.round(e.duration / 60)}分` }),
      el("small", { textContent: [e.show.name, `${d.getMonth() + 1}月${d.getDate()}日`, heard.has(e.id) ? "聞いた" : at].filter(Boolean).join("、") }));
    b.addEventListener("click", () => { setCurrent(e); play(); });
    return el("li", { className: [e === current && "current", heard.has(e.id) && "heard"].filter(Boolean).join(" ") }, b);
  }));
  $("more").hidden = list.length <= shown;
}

function showSeek(sec, total) {
  const p = total ? Math.min(100, (sec / total) * 100) : 0;
  $("seek").value = p;
  $("seek").style.setProperty("--p", `${p}%`);
  $("seek").setAttribute("aria-valuetext", `${clock(sec)}（全体 ${clock(total)}）`);
  $("cur").textContent = clock(sec);
}

function setCurrent(e) {
  if (current && !audio.paused) savePos(true);
  current = e;
  $("nowShow").textContent = e.show.name;
  $("nowTitle").textContent = e.title;
  $("dur").textContent = clock(e.duration);
  $("cover").src = $("miniCover").src = e.show.art;
  $("miniTitle").textContent = e.title;
  $("message").textContent = "";
  showSeek(pos[e.id] || 0, e.duration);
  applySpeed();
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
  audio.playbackRate = prefs.speed[current.show.lang];
  if (!endAt || Date.now() >= endAt) startTimer();
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: current.show.name, album: "寝る前ラジオ", artwork: [{ src: current.show.art, sizes: "300x300" }] });
  }
  try {
    await audio.play();
  } catch (e) {
    if (e.name === "NotAllowedError") $("message").textContent = "もう一度、再生ボタンを押してください。";
  }
}
function pause() { savePos(true); audio.pause(); }
function next() {
  setCurrent(pick(episodes()));
  play();
}

// 画面が消えている間も、音が流れていれば timeupdate は届く。だから時間の確認はここでする
function tick() {
  if (audio.paused) return;
  const total = audio.duration || current.duration;
  if (!seeking) showSeek(audio.currentTime, total);
  savePos(false);
  if (endAt) {
    const left = (endAt - Date.now()) / 1000;
    if (left <= 0) {
      pause();
      endAt = 0;
      audio.volume = 1;
      $("message").textContent = "おやすみなさい";
      renderStatus();
      return;
    }
    audio.volume = Math.min(1, left / FADE);
  }
  renderStatus();
}

audio.addEventListener("timeupdate", tick);
function renderButtons() {
  for (const id of ["play", "miniPlay"]) {
    $(id).querySelector("use").setAttribute("href", audio.paused ? "#i-play" : "#i-pause");
    $(id).setAttribute("aria-label", audio.paused ? "流す" : "止める");
  }
}
audio.addEventListener("play", () => { $("message").textContent = ""; renderButtons(); renderTimers(); renderStatus(); });
audio.addEventListener("playing", () => { errors = 0; });
audio.addEventListener("waiting", () => { $("message").textContent = "読みこんでいます"; });
audio.addEventListener("canplay", () => { if ($("message").textContent === "読みこんでいます") $("message").textContent = ""; });
audio.addEventListener("pause", () => { renderButtons(); renderStatus(); });
audio.addEventListener("loadedmetadata", () => { $("dur").textContent = clock(audio.duration); });
audio.addEventListener("ended", () => {
  heard.add(current.id);
  save("radio:heard", [...heard]);
  delete pos[current.id];
  loadedId = "";
  save("radio:pos", pos);
  if (prefs.min === TO_END || (endAt && Date.now() >= endAt)) {
    endAt = 0;
    setCurrent(pick(episodes()));
    renderButtons();
    $("message").textContent = "おやすみなさい";
    return;
  }
  next();
});
audio.addEventListener("error", () => {
  loadedId = "";
  // 1つだめなら次へ。3つ続いたら、通信がおかしいとみて止める
  if (++errors < 3) next();
  else { errors = 0; audio.pause(); renderButtons(); $("message").textContent = "音声を読みこめませんでした。通信を確かめてください。"; }
});

const toggle = () => (audio.paused ? play() : pause());
$("play").addEventListener("click", toggle);
$("miniPlay").addEventListener("click", toggle);
$("miniTitle").addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }));
$("back15").addEventListener("click", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
$("skip").addEventListener("click", next);
$("fwd30").addEventListener("click", () => { if (audio.readyState) audio.currentTime = Math.min(audio.duration, audio.currentTime + 30); });
const renderShuffle = () => $("shuffle").setAttribute("aria-pressed", String(!!prefs.shuffle));
$("shuffle").addEventListener("click", () => {
  prefs.shuffle = !prefs.shuffle;
  save("radio:prefs", prefs);
  renderShuffle();
  if (prefs.shuffle && audio.paused) setCurrent(pick(episodes()));
  else $("message").textContent = prefs.shuffle ? "次の回から、ばらばらに流します" : "次の回から、新しい順に流します";
});
renderShuffle();
$("seek").addEventListener("input", () => {
  seeking = true;
  const total = audio.duration || current.duration;
  $("seek").style.setProperty("--p", `${$("seek").value}%`);
  $("cur").textContent = clock(($("seek").value / 100) * total);
});
$("seek").addEventListener("change", () => {
  seeking = false;
  const total = audio.duration || current.duration;
  const to = ($("seek").value / 100) * total;
  if (loadedId === current.id && audio.readyState) audio.currentTime = to;
  pos[current.id] = Math.floor(to);
  save("radio:pos", pos);
  showSeek(to, total);
});
$("more").addEventListener("click", () => { shown += 24; renderList(); });
addEventListener("pagehide", () => savePos(true));

// 再生の部分が画面から消えたら、下に小さい再生バーを出す
new IntersectionObserver(([x]) => { $("mini").hidden = x.isIntersecting; }).observe(document.querySelector(".controls"));
// タイマーの「何時まで」を、止まっている間も合わせておく
setInterval(() => { if (document.visibilityState === "visible" && !$("timers").contains(document.activeElement)) renderTimers(); }, 30000);

// ロック画面・イヤホンのボタン
if ("mediaSession" in navigator) {
  const on = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch {} };
  on("play", play);
  on("pause", pause);
  on("nexttrack", next);
  on("seekbackward", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
  on("seekforward", () => { audio.currentTime += 30; });
}

const last = all.find((e) => e.id === prefs.last && e.show.lang === prefs.lang);
setCurrent(last && !heard.has(last.id) ? last : pick(episodes()));
renderTimers();
renderStatus();
renderShows();
renderList();
