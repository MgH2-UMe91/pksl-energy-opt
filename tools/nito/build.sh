#!/bin/sh
# にとよんツールの計算部品を nito/nito-calc.js にまとめる(tools/nito/entry.ts が入口)。
# 元: 同じ親フォルダの pokesleep-adfree(nitoyon/pokesleep-tool の写し。読むだけ)。esbuild もそこの node_modules のものを使う。
#   sh tools/nito/build.sh   (pksl-energy-opt のフォルダで)
set -e
cd "$(dirname "$0")/../../../pokesleep-adfree"
"${NODE:-node}" node_modules/esbuild/bin/esbuild ../pksl-energy-opt/tools/nito/entry.ts \
  --bundle --format=iife --global-name=NITO --platform=browser --target=es2020 --charset=utf8 --legal-comments=none --minify \
  --banner:js="/* にとよんツール(nitoyon/pokesleep-tool)の計算部品。MIT License, Copyright (c) 2023-2026 nitoyon。元の版は nito/SOURCE.md。tools/nito/build.sh で作る(手で直さない) */" \
  --outfile=../pksl-energy-opt/nito/nito-calc.js
