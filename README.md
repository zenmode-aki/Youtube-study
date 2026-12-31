# My Study Tube

自分の好きなYouTubeチャンネル・再生リストの動画だけを見るための、勉強用サイト。

- サイドバーからカテゴリ（AGIピル・自分のチャンネル・筋トレ・AI・テック・メンタル・お笑い・エンタメ・音楽）やチャンネルで絞り込める
- 再生位置を覚えていて「続きから見る」ができる。9割見たら自動で視聴済みになる
- `…/Youtube-study/#v=動画ID` で開くと、自分の動画だけを並べて、その1本を開く（YouTube のおすすめが出ない）
- 再生速度（1x〜2x）と「自動で次へ」の設定を覚えておける
- 視聴の記録は、そのブラウザの中（localStorage）だけに保存される

## チャンネルを追加・変更する

[config.json](config.json) の `sources` に1行足す。

```json
{ "type": "channel", "id": "UCxxxx", "name": "表示名", "category": "tech", "limit": 30 }
```

- `type`：`channel`（チャンネル）か `playlist`（再生リスト）
- `limit`：取得する本数。最新から数える。`"all"` で全部
- `shorts`：`true` ならショートも入れる（自分のチャンネルだけ）
- `category`：`categories` の `id` のどれか

いいねの数で並べる棚（🔥 大バズり）は `"type": "videos"` に `"showLikes": true` を付け、`ja` に「動画ID: 日本語の題」を書く。

## 寝る前ラジオ（radio.html）

日本語と英語の番組を、サイトの中で流すページ。番組が RSS で配っている音声を直接流すので、スマホの画面を消しても音が続く。音声ファイルはこのリポジトリに置かない。番組を足すときは [radio.json](radio.json) の `shows` に1行足す（`npm run radio` で `data/radio.js` を作る）。

## 手元で動かす

```sh
npm run fetch   # 動画を取得して data/videos.js を作る（.env に YOUTUBE_API_KEY が必要）
npm start       # http://localhost:5173 で開く
```

## 本番（GitHub Pages）

`main` に push すると GitHub Actions が動いて公開される。毎日 6:00・9:30・18:00（日本時間）にも動画を取り直して公開し直す。
APIキーはリポジトリの Secrets（`YOUTUBE_API_KEY`）に入れてあり、公開されるファイルには含まれない。

## 2026-12-23 に外したもの

本人の希望で、仕事・プログラミング・家／ミニマリストの全部と、AI・テックの「本気AI」「海外Yパパ」以外を外した。海外Yパパは AI・テックの話だけを一覧に出し、ほかはおやすみモードでだけ流す。（2026-12-31 から、歌は「🎵 音楽」にも並べる。`app.js` の `SONG_RE` と `Y_PAPA_SONGS`）戻したいときは、git の1つ前の `config.json` にある行を足す。
