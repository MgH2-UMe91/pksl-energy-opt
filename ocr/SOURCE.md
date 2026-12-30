# ocr/ の出どころ

IVimporter(自作の別アプリ `sleep-box-import`、版61・コミット 278e036)からコピーしたもの。IVimporter 本体は変更していない。

| ファイル | 元 | このアプリでの変更 |
|---|---|---|
| `reader.js` | `js/reader.js` | あり(下記) |
| `match.js` | `js/match.js` | なし |
| `data/*.js` | `data/` の pokemon・dict・skills・ingcolor・berryfeat・evolution・pokeicons | ユキハミ・モスノウ・リオル(ホリデー)を pokemon・skills・pokeicons・evolution に手で足した(2026-12-30、nitoyon の 91a8afe0 から) |
| `vendor/` | `vendor/`(Tesseract.js 5.1.1 と学習データ。Apache License 2.0) | なし |
| `THIRD-PARTY-LICENSES.txt` | 同名 | なし(中の `data/…` は `ocr/data/…` のこと) |
| `ocr-entry.js` | (新規) | 読み取り結果 → BOXの1匹の下書き |

## reader.js の変更点

1. **vendor の場所**:`new URL('../', …)` → `new URL('./', …)`(vendor を `ocr/vendor` に置いたため)
2. **JPEG対策(色の判定を差で行う)**:チャット経由で色が薄くなったJPEGでも目印が見つかるように、4つの判定を書き換えた。

   | 判定 | IVimporter(元) | このアプリ |
   |---|---|---|
   | 見出しの緑 `isBandGreen` | `r < 90 && g > 180 && b < 150` | `g > 160 && g - r > 80 && g - b > 60` |
   | 名札の赤 `isCardRed` | `r > 225 && g > 80 && g < 150 && b > 50 && b < 130` | `r > 200 && r - g > 90 && r - b > 110 && g > 70` |
   | スキル枠 `isFrameOrange` | `r > 215 && g > 150 && b < 150` | `r > 180 && r - b > 100 && r >= g && g > 120` |
   | 「Lv.」の緑の文字 `isTextGreen` | (もともと差で判定) | 変更なし |

3. **JPEG対策(色の戻し)**:目印4色(見出しの緑・名札の赤・文字の灰色・白)の実際の色を測り、PNGでの色に戻す一次式を画像全体に当ててから読む(`restoreColors`)。PNGとの差が25未満なら何もしない。食材の絵・ポケモンの姿・▲▲/▼▼ の色の比較が、PNGと同じ条件になる。
4. **縮小された画像の拡大**:幅が1053画素(1170の9割)未満なら、1170まで広げてから読む(`getPixels`)。
5. **追加の読み取り**(`readExtra` まわり):SP(数字とカンマだけを許して5回読み、多数決)、おてつだい時間と最大所持数(明るい緑の札の行を探して読む)、性格の ▲▲/▼▼ の項目名。
6. **確認画面用の切り抜き**:`res.crops` に各項目の小さな画像を入れる。

## IVimporter に同じJPEG対策を入れるとき

`js/reader.js` の3行(上の表の「IVimporter(元)」)を「このアプリ」の式に置き換えれば、目印は見つかるようになる。
食材の絵や種族の推定(色の比較)まで PNG と同じ精度にするには、3 の `refColors` / `restoreColors` も入れて、`analyze` の最初で
`locate` のあとに色を戻し、もう一度 `locate` する。基準の色 `REF_PNG` は IVimporter の見本29枚で測った値なので、そのまま使える。
