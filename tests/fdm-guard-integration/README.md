# 細枠比較の画面記録

[統合 #193](https://github.com/Takazudo/zudo-case/issues/193) の実モデル確認。R-01～03修正後のビルドは `b13c5517d51369d719607aac6b998f719923abf4`。Node 26.15.1、pnpm 10.30.3、Playwright 1.62.0、環境付属の Chromium 156.0.8078.79、ja-JP、390×844、明、タッチ有効、倍率1。公式配布先のHTTP 403により、CIのChromium 151とは版が異なる。

`pnpm build` と `pnpm prepare:worker-assets` の後、`dist-preview` を静的配信し、`/previews/fdm-guard-01/index.html` に下表のハッシュを付けて直接開く。指定のモードにして細枠案を撮影し、現行へ切り替えて再撮影する。期待値は同じ視点・同じ領域で形状だけを比較できること。全5組で canvas の data-ready が指定の材・機種・蓋・案・モードに一致し、data-camera は切替前後で同値。表示領域は幅390、高さ371.36 CSS px。いずれも描画され、比較操作が見える。設計寸法や被覆率の判定には各台帳の数値検査を使う。

| 条件と観察箇所 | 現行 | 細枠案 |
| --- | --- | --- |
| `#acrylic_7u40-metal_30` 透明板と浅蓋の着座 | ![現行](acrylic_7u40-metal_30-seat-390-light-before.png) | ![細枠案](acrylic_7u40-metal_30-seat-390-light-after.png) |
| `#metal_10box-metal_50` 段付き本体 | ![現行](metal_10box-metal_50-body-390-light-before.png) | ![細枠案](metal_10box-metal_50-body-390-light-after.png) |
| `#metal_3u84-metal_30` 本体中央のタブ | ![現行](metal_3u84-metal_30-body-390-light-before.png) | ![細枠案](metal_3u84-metal_30-body-390-light-after.png) |
| `#metal_7u40-metal_30` 角の縦帯 | ![現行](metal_7u40-metal_30-corner-390-light-before.png) | ![細枠案](metal_7u40-metal_30-corner-390-light-after.png) |
| `#metal_7u84-metal_50` 分割枠と蓋の分解 | ![現行](metal_7u84-metal_50-explode-390-light-before.png) | ![細枠案](metal_7u84-metal_50-explode-390-light-after.png) |
