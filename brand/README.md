# ZUDO CASE の共有カードと favicon

承認済みのリンク共有カード（`09-pot-dials`）と、それに合わせた favicon です。トップページの図は`project/site-imagery/`が持ちます。図もカードも装飾用で、採用済みの設計・寸法・製作データを示すものではありません。

## ファイル

| ファイル | 役割 |
|---|---|
| `source/social-card.svg` | 承認済みの 1200×630 共有カード。パスのみで、フォントや外部資産なしで描画できる |
| `source/render-social-card.cjs` | SVG を 3600 px 幅でラスタライズし、不透明な 1200×630 PNG にする |
| `public/img/social-card.png` | 公開する共有カード。`og:image` と `twitter:image` |
| `public/favicon.svg` | `#111111`、`prefers-color-scheme: dark` では `#ffffff` |
| `public/favicon.ico` | 白地に黒の図。16/32/48 |
| `public/favicon-16x16.png`、`public/favicon-32x32.png` | 白地に黒の図 |
| `public/apple-touch-icon.png` | 180×180。白地に黒の図、周囲 16 px |

背景は `#191b1d`。左右のつまみ装飾は象牙 `#d4d2c9`、薄紫 `#c2b8cc`、灰色 `#66696a` です。この配色は共有カード専用です。

## 再生成

通常のサイトビルドはコミット済みファイルだけを使い、次の道具は不要です。

リポジトリの Node で、一時ディレクトリへ描画用パッケージを入れます。

```sh
social_tools="$(mktemp -d)"
npm install --prefix "$social_tools" --no-save --package-lock=false \
  @resvg/resvg-js@2.6.2 sharp@0.35.6
NODE_PATH="$social_tools/node_modules" node brand/source/render-social-card.cjs
```

描画は `public/img/social-card.png` だけを書き出します。承認済み SVG から再生成した PNG は、コミット済み PNG とバイト単位で一致します。

favicon の SVG が正です。ICO / PNG / apple-touch-icon は、同じ SVG を白地へ重ねた派生です。SVG を差し替えたら、同じ描画手順でラスタも作り直します。
