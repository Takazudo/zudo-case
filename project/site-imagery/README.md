# サイトのトップページ図

ZUDO CASEのトップページ図の編集元です。図はモジュラーシンセ用ケースの枠とレールを表す装飾用のブランド図で、採用済みの設計・寸法・製作データを示すものではありません。

| ファイル | 役割 |
|---|---|
| `build.py` | 編集元。図形をここで変更する |
| `public/img/zudo-case-logo.svg` | 生成したトップページ図。透明背景の単色で、zudo-docのCSSマスク表示用 |

リンク共有用カードとfaviconの編集元・再生成手順は`brand/README.md`にあります。

## 再生成

```sh
python3 project/site-imagery/build.py          # ロゴSVGを書き出す
python3 project/site-imagery/build.py --check  # SVGが編集元と一致するか確認
```
