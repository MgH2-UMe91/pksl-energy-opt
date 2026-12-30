# nito/nito-calc.js の出どころ

1匹ごとの計算(おてつだい時間・食材確率・スキル確率と天井・食材とスキルの値・きのみのエナジー・最大所持数・げんきの区切り)と、ポケモンのデータに使っている、にとよんツールの部品です。

- 元: nitoyon/pokesleep-tool(MIT License、Copyright (c) 2023-2026 nitoyon。全文は `LICENSE-pokesleep-tool.txt`)
- 手元の写し: `pokesleep-adfree`(pokesleep-tool を自分用に写したもの。このアプリと同じ親フォルダに置く。読むだけで、変更していない)
- 版: nitoyon/pokesleep-tool のコミット **3d21f8e5**(「IV: Rename recipe usage label」)。写しの HEAD は 88a706dc(広告なし版の追加分だけのコミットで、下のファイルは変えていない)
- 取り込んだ日: 2026-12-02
- 2026-12-09:にとよんの **82ce24f3**(ヒスイガーディ・ヒスイウインディ、おてつだいカバーS、きのみバーストのきのみエリア補正)まで取り込み直した。写し(pokesleep-adfree のブランチ adfree)はまだ 88a706dc で上流を取り込んでいないので、82ce24f3 の src を `git archive` で別の場所に出して作った(`tools/nito/build.sh` と同じ入口・同じ esbuild)
- 2026-12-30:にとよんの **91a8afe0**(ユキハミ・モスノウ・リオル(ホリデー)の追加、ばけのかわの日数の直し、ホリデー2026・ニューイヤー2027 の event.json)まで取り込み直した。`pokesleep-adfree` は 91a8afe0 をマージ済み(6a683026)で、まとめた src のファイルは 91a8afe0 と同じ(`git status` で変わっている src は1つも入っていない)
- 使ったファイル(esbuild でまとめたもの。中身は変えていない):
  - src/data/pokemon.json・pokemons.ts・fields.ts・field.json・events.ts・event.json
  - src/i18n/ja/pokemons.json・data.json・skills.json(日本語名)
  - src/util/PokemonIv.ts・Nature.ts・SubSkill.ts・SubSkillList.ts・MainSkill.ts・Berry.ts・PokemonRp.ts・PokemonStrength.ts・StrengthParameter.ts・Energy.ts・HelpCount.ts など(PokemonStrength が読むもの)
- 作り方: `sh tools/nito/build.sh`(入口は `tools/nito/entry.ts`。esbuild は写しの node_modules のもの)
- 違いの一覧を出す道具: `node tools/nito/compare.js`(元ツール v6.10 との突き合わせ。結果は tools/nito/diff-report.json)

このアプリ側のつなぎは `js/nito-db.js`(データの形を元ツールに合わせる)と `js/nito-prep.js`(engine の候補の下準備などを差し替える)。

## 伝説・幻の区分(編成のルール、2026-12-03)

`js/team-rule.js` の「伝説・幻は1チームに1匹まで(ラティアス+ラティオスだけ2匹)」の判定に使う区分は、にとよんツールの `getPokemonRarity`(src/data/pokemons.ts)。
レベル25までに要る経験値の種類で分けていて、1080 = 伝説、1320 = 幻。3d21f8e5 の時点で:

- 伝説: ミュウツー・ライコウ・エンテイ・スイクン・ラティアス・ラティオス・クレセリア
- 幻: ミュウ・ダークライ

新しい伝説・幻が増えたときは、にとよんのデータを取り込み直せば自動で入る(経験値の種類が同じなら)。
