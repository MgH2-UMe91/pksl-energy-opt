# 編成ナビ for ポケモンスリープ(非公式)

> **下書き(2026-12-04)**。リポジトリ `pksl-energy-opt` はまだ作っていません。

豆腐メンタルパパさん(パパさん)の[エナジー最適化ツール](https://simulator.tofumentalpapa.com/optimizer.html) v6.10 を元にした Web アプリです。ポケモンスリープの BOX のポケモンから、1週間のエナジーが最大になるように、時間帯ごとの5匹の編成と料理を提案します。サーバーを使わず、ブラウザの中だけで動きます。ホーム画面に追加すると、通信がなくても使えます。

**パパさんのツールの公式版や写しではありません。** パパさんの了解を得て、そのコードを元に別の人が作った、別の非公式ツールです。画面・取り込み・読み取り(OCR)などは独自に作っていて、結果がパパさんのツールと同じになるとは限りません。このアプリの不具合や質問は、パパさんではなく、このリポジトリの Issues へお願いします。

**ポケモンスリープの非公式ファンツールです。** 株式会社ポケモンをはじめ、ゲームの権利を持つ会社とは関係ありません。結果は目安です。

## できること

- **BOX**:にとよんツール・IV Importer の CSV、パパさんツールの JSON の取り込み。ポケモンの詳細画面のスクショからの読み取り(OCR)。手で追加。
- **候補**:計算に使うポケモンを選ぶ(上限200匹。レベル順・1匹ずつの見込みエナジー順で自動でも選べる)。
- **条件**:フィールド・好物・フィールドボーナス・なべ・週末備蓄(食材の画面のスクショから個数を読める)・イベント・起床/料理/就寝の時刻など。
- **レシピLv**:料理一覧のスクショからレベルを読み取れる。
- **結果**:1週間21の時間帯ごとの編成と入れ替え、21食の料理、「今やること」。ホーム画面の総エナジーのスクショで、実績と予測を比べられる。
- 伝説・幻のポケモンは、1つのチームに1匹まで(ラティアスとラティオスの組み合わせだけ2匹)。

データ(BOX・条件・結果)は使う端末のブラウザにだけ保存します。スクショも端末の中で読み取り、外へは送りません。広告・解析ツールはありません。

## 使い方

公開ページ(予定):https://mgh2-ume91.github.io/pksl-energy-opt/

手元で動かすとき(ビルドは不要):

```sh
python tools/serve.py     # http://localhost:8765/
```

`file://` では Worker が動かないので、サーバーから開いてください。開発中(localhost)は Service Worker を登録しません(試すときは `localStorage.pkopt_sw_dev = "1"`)。

## 計算の出どころ

| 部分 | 出どころ |
| --- | --- |
| 5匹の編成の探し方、1週間の時間の流れ、料理の選び方(線形計画法)、料理チャンスの積み上げ、なべの容量、レシピのデータ | 豆腐メンタルパパさんの[エナジー最適化ツール](https://simulator.tofumentalpapa.com/optimizer.html) v6.10(`engine/`) |
| ポケモン1匹ごとの計算(おてつだい時間・食材確率・スキル確率と天井・食材とスキルの値・きのみのエナジー・最大所持数・性格とサブスキル・げんきの区切り)、ポケモンのデータ、伝説・幻の区分 | nitoyon さんの [pokesleep-tool](https://github.com/nitoyon/pokesleep-tool)(`nito/`。元の版は `nito/SOURCE.md`) |
| 両者のつなぎ、BOX・候補・OCR・結果の画面、時刻・大成功の確率の設定、伝説・幻のルール | このリポジトリ |

両ツールの計算の違いの一覧は `nito/DIFF.md` にあります。

## フォルダとライセンス

このリポジトリは、フォルダごとにライセンスや使ってよい範囲が違います。リポジトリ全体に1つのライセンスが付いているわけではありません。作者自身のコードは MIT License(`LICENSE`)で、それ以外は下の表のとおりです。特に `engine/` はオープンソースのライセンスではないので、下の表を確かめてから使ってください。

| フォルダ・ファイル | 中身 | ライセンス |
| --- | --- | --- |
| `index.html` `css/` `js/` `sw.js` `manifest.webmanifest` `icons/` `ocr/*.js` `tests/`(`tests/fixtures/expected-v6.10.json` を除く) `tools/`(`tools/extract-core.*`・`tools/extract-report.json` を除く) | このアプリ(作者自身のコード) | **MIT License**(`LICENSE`)。この行の部分だけに付きます |
| `nito/nito-calc.js` | nitoyon/pokesleep-tool の計算部品を esbuild でまとめたもの(中身は変えていない) | MIT License, Copyright (c) 2023-2026 nitoyon(`nito/LICENSE-pokesleep-tool.txt`) |
| `engine/`、`tests/fixtures/expected-v6.10.json`、`tools/extract-core.*`、`tools/extract-report.json` | 豆腐メンタルパパさんのエナジー最適化ツール v6.10 のコードとデータ(`optimizer-core.js` は計算部分の抜き出し)と、そこから作ったテストの正解・抜き出しの道具 | パパさん(作者)の了解を得て掲載しています。**個人利用の範囲で使ってください。販売などの商用利用はできません。** オープンソースのライセンス(MIT など)ではありません |
| `ocr/vendor/` | Tesseract.js 5.1.1・tesseract.js-core・学習データ(eng / jpn) | Apache License 2.0(`ocr/vendor/README.txt`・`LICENSE-tesseract.js.md`) |
| `ocr/data/` | 読み取り用のデータ(自作の IV Importer から写したもの) | 一部が nitoyon/pokesleep-tool(MIT)・nerolis-lab(Apache-2.0)・PokeAPI(BSD-3-Clause)由来(`ocr/THIRD-PARTY-LICENSES.txt`) |
| `vendor/yumekui/` | BOX の表示の部品(自作の部品集の写し) | 作者自身の部分は MIT License(`LICENSE`)。見た目の寸法や色・アイコンのデータは nitoyon/pokesleep-tool(MIT)由来(`vendor/yumekui/THIRD-PARTY-LICENSES.txt`) |

ポケモンの名称などの権利は、各権利者に帰属します。ポケモンの絵・ゲームの画像は含めていません(色の四角アイコンは、色の帯と目印の四角だけのものです)。

## テスト

`tests/index.html` をサーバーから開くと、計算・取り込み・候補・OCR などをまとめて確かめます。OCR の見本の画像(`tests/ocr-samples/`)は個人のスクショなので、リポジトリには入れていません。
