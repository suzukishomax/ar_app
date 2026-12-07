# AR チャットルーム（feature/ar-chat ブランチ）

AR 空間に固定されたチャットルーム。1 つのルームで複数人がリアルタイムにコメントし合う。

- 相手のコメントは**左**、自分のコメントは**右**
- 画面を**ドラッグ**するとチャットが上下にスクロール（指を離すと慣性で流れる）
- 文字は**押し出した立体文字**。吹き出しの中は透過で、**枠線だけ**が立体で浮かぶ
- フォントは 7 種類から選べる（ゴシック / 極太 / 丸 / 明朝 / 筆 / ドット / ポップ）。
  フォントはメッセージごとに保存されるので、相手にも同じフォントで見える
- デザインは画面右上で切り替え
  - **シンプル** … LINE と同じく上から下へ流れる、正面向きの縦の板
  - **アート** … 空間に文字が散らばり、スクロールで選んだ「主」のメッセージだけが大きく組み上がって読める。
    主の文字も 1 文字ずつ大きさ・角度が少し揺らぎ、前後のメッセージは少し崩れ、遠いものほど文字がばらけて
    ボードの周りを渦を巻くように漂う。ドラッグで主を切り替え（離すと一番近いメッセージにピタッと止まる）。
    崩れ方はメッセージ ID から作る固定の乱数で決まるので、毎回同じ法則で崩れる（`src/chat/art-board.js`）
  - **近未来** … 一点透視で奥へ倒した板。上にスクロールすると**右奥**へ流れていく。
    発光する立体文字・HUD 風ブラケット・グリッド・浮遊粒子・登場時のグリッチ。
    下へドラッグすると過去のメッセージを一番手前まで引き寄せて読める
- チャット群は 1 枚の平面として空間に固定されるので、スマホを傾ければ斜めに見える。
  見失ったら右上の ⟲ で目の前に置き直す。
  SLAM の推定ノイズによる小刻みな震えは、カメラ姿勢の平滑化（`src/core/pose-filter.js`）で抑えている
- **アニメーション付きスタンプ**（入力欄の ☺ から）。届いたときに 1 回アニメーションして静止画になり、
  タップすると再生し直す（LINE と同じ）
  - ❗ 赤い立体のびっくりマークが跳ねながら 2 回バク転し、着地でつぶれる
  - 😀 立体の絵文字が遠くから近づいてカメラの横を通り過ぎ、コメント欄に収まる
  - 😭 顔が震えながら、両目から涙の粒が飛び散る
- ログイン不要。端末ごとにランダムな ID を保存し、表示名は左下のボタンで変更できる
- ルームは URL の `?room=名前` で分かれる（既定は `lobby`）。左上のボタンからも変更可

### URL パラメータ

| パラメータ | 内容 |
|---|---|
| `?room=xxx` | ルーム名（英数字・`-`・`_`） |
| `?design=simple` / `future` / `art` | 最初に表示するデザイン |
| `?desktop` | PC 用プレビュー（カメラなし）。複数タブで開けばチャットの動作確認ができる |
| `?demo` | サンプル会話を表示（DB には保存しない） |
| `?smooth=0`〜`3` | カメラ姿勢の震え止めの強さ。0 = なし / 1 = 弱 / 2 = 標準（既定） / 3 = 強 |

例: `https://<user>.github.io/<repo>/feature-ar-chat/?desktop&demo&design=future`

### 構成（チャット部分）

```
src/app.js                 チャットの UI・接続・ドラッグ操作のまとめ役
src/chat/board.js          空間に固定するボード（シンプル・近未来。配置・レイアウト・スクロール・慣性）
src/chat/art-board.js      アートモードのボード（文字単位で散らばる / 組み上がる）
src/chat/message-view.js   1 メッセージ → 立体文字 + 枠線の 3D オブジェクト
src/chat/themes.js         デザイン 2 種（サイズ・傾き・色・アニメーション・装飾）
src/chat/stamps.js         アニメーション付きスタンプ（3D・再生/静止）
src/chat/fonts.js          フォント一覧（Google Fonts）
src/chat/text-canvas.js    折り返し・Canvas 描画
src/chat/store.js          保存とリアルタイム同期（Firebase / ローカル）
src/chat/identity.js       ログインなしの簡易 ID・ルーム名
src/core/desktop.js        ?desktop 用の PC プレビュー
database.rules.json        Firebase のセキュリティルール
```

立体文字は、文字を描いたテクスチャの板を奥行き方向に何枚も重ねて作っている
（three.js の TextGeometry は日本語フォントだと変換データが数十 MB になるため）。

## データベース（Firebase Realtime Database）の準備

GitHub Pages は静的ホスティングなので、メッセージの保存とリアルタイム配信は
Firebase Realtime Database（無料の Spark プランで十分）を使う。
**未設定のままでも動く**（その場合は同じブラウザのタブ間だけで同期する「ローカルモード」。
右上の丸が黄色になる。緑 = オンライン）。

1. [Firebase コンソール](https://console.firebase.google.com/) でプロジェクトを作成
   （Google アナリティクスは不要）
2. 「構築 → Realtime Database → データベースを作成」。ロケーションは
   `asia-southeast1`（シンガポール）など。「ロックモード」で開始してよい
3. 「ルール」タブに [`database.rules.json`](database.rules.json) の中身を貼って「公開」
   （誰でも読み書きできるが、追記のみ・200 文字まで・決まった項目だけに制限している）。
   ルールファイルを更新したら（スタンプ追加時など）、同じ手順で貼り直す
4. 「データ」タブ上部の URL（`https://xxxx-default-rtdb.<region>.firebasedatabase.app`）をコピー
5. GitHub リポジトリの **Settings → Secrets and variables → Actions → Variables** で
   `FIREBASE_DATABASE_URL` にその URL を登録
6. ブランチに push すると、Actions がその URL を埋め込んでビルド・デプロイする

ローカル開発で Firebase につなぐ場合は `.env.example` を `.env.local` にコピーして URL を入れる。

> ログインなしなので、URL を知っている人は誰でも書き込める。社外に広く公開する場合は
> Firebase の匿名認証 + App Check を追加すること。

---

# AR Text Base（8th Wall × three.js）

スマホのブラウザだけで動く Web AR の **土台（main ブランチ）**。
画面をタップすると、入力した文字がその場所（机・床・壁）に固定されて置かれる。

ここから派生ブランチを切って、空間メモ・ゲームなど色々なパターンを試す前提の構成。

## 構成

```
index.html              8th Wall の読み込み + UI
src/main.js             エントリーポイント
src/app.js              ★ 体験の中身（ブランチごとにここを書き換える）
src/core/ar.js          8th Wall の起動（カメラ・SLAM・three.js）※基本触らない
src/core/text-label.js  文字 → 3D の板（Canvas 描画なので日本語・絵文字 OK）
src/core/placement.js   タップ位置 → 空間座標（hitTest → 地面 → 前方 1m）
src/core/three-global.js  window.THREE の公開
scripts/copy-8thwall.js xrextras / landing-page を public/external にコピー
.github/workflows/deploy.yml  push したブランチを GitHub Pages に自動公開
```

8th Wall の 2 層構造（技術構成資料どおり）:

| 層 | パッケージ | 取得方法 |
|---|---|---|
| フレームワーク（MIT） | `@8thwall/xrextras`, `@8thwall/landing-page` | npm → ビルドに同梱 |
| SLAM エンジン（非公開バイナリ） | `@8thwall/engine-binary@1.0.0` | jsDelivr から読み込み（バージョン固定） |

## ローカルで試す

```bash
npm install
npm run dev          # https://<PCのIP>:5173/ で起動
npm run qr           # 同じ Wi-Fi のスマホ用 QR をターミナルに表示
```

自己署名証明書なので、スマホで開くと警告が出る →「詳細」から続行する。

## デプロイ（無料・自動）

GitHub に push するだけで、**ブランチごとに別 URL** で GitHub Pages に公開される。

| ブランチ | URL |
|---|---|
| `main` | `https://<user>.github.io/<repo>/main/` |
| `feature/memo` | `https://<user>.github.io/<repo>/feature-memo/` |

- 公開 URL とQRコードは GitHub の **Actions → 実行結果の Summary** に表示される
- PC でその URL を開くと、画面に **スマホ用 QR コード** が出る（8th Wall の landing-page 機能）
- 任意の URL の QR を出す: `npm run qr -- https://...`

### 新しいパターンを試すとき

```bash
git switch main
git switch -c game/xxxx     # 派生ブランチを作る
# src/app.js を書き換える
git push -u origin game/xxxx  # → .../game-xxxx/ に公開
```

## 今後：複数人で空間メモを共有するには

SLAM の座標原点は「アプリを起動した位置」になるため、端末ごと・起動ごとに座標がズレる。
オフィス内で共有するには **共通の基準点** が必要。

- **案 A: イメージターゲット（おすすめ）** — 各デスクや壁に印刷したマーカーを貼り、
  マーカー基準の相対座標でメモを保存。engine-binary に Image Targets が含まれている
- **案 B: 起動位置を揃える** — 床のマークの上で起動するルール。手軽だが精度は低い

データ保存は Firebase / Supabase 等の無料枠で、`src/app.js` の `notes` 配列を同期する想定。

## ライセンス・クレジット

- `@8thwall/engine-binary` は Niantic Spatial, Inc. の XR Engine License Agreement に従う
  （非公開・改変禁止・有料かつ価値の大部分が本エンジン由来の製品には使えない）。
  画面下部にクレジットを表示している。詳細は https://8thwall.org/docs/open-source を参照
- `@8thwall/xrextras`, `@8thwall/landing-page`: MIT License
- three.js: MIT License
