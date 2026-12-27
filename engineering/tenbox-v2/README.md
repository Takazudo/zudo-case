# 10BOX-v2（2 × 3U60HP）

現行版は**10BOX-V2-FEEDBACK-R03**（[開発記録 #175](https://github.com/Takazudo/zudo-case/issues/175)）です。公開は最新のみです。

- 現行の台帳は `project/tenbox-v2/current.json`、設計・印刷・組立の説明は `src/content/docs/tenbox-v2/` にあります。
- `current/package/10box-v2-feedback-r02.zip` は不変の原本です。SHA-256 は `51ae0cc7614e609bd3f829bb94da8ba5e1484ce8bdd673798b2c43db39aabbae` です。
- `current/package/10box-v2-feedback-r03.zip` はその同梱ソースからの派生です。SHA-256 は `d9354d1df46e04a51df95cf0a33eb3de224213196bf7cf2a30a1dd90595c3499` です。`current/r03-generator.patch` は両ZIPの `source/` のうち生成コードとパラメータの差分です。固定入力・ロックは同じです。
- `current/retained/` には継続する天板・8mmスペーサー・スタンドの入力を保存します。元の場所、コミットとハッシュは台帳にあります。

## 変更と再検査

R02から着座と下縁を変えず、四辺に10mmの直壁を追加して主壁を61mmから71mmにしました。生成元はR8の固定入力なので、コード内の移動量は累計30mmです。天板は下面Z138、上面Z143です。組立データのメッシュは配置済みで、元の変換行列は再適用しません。

R03 ZIPを作業ディレクトリに展開し、`source/` から次を実行します。Python 3.12.14、CadQuery 2.7.0、NumPy 2.3.5、SciPy 1.17.0、trimesh 4.11.1を使います。

```sh
uv sync --locked
uv run python build.py --out ../new-output
uv run python package.py --out ../new-output --deliverables ../new-archive
```

リポジトリのルートから同じPython環境で `python3 engineering/tenbox-v2/current/verify-r03.py` を実行します。四辺をZ90で分割し、下部、10mmの追加帯、窓と穴を含む上部を原本と比較します。組立は固定125点、天板と金具類の移動73点、延長した縁4枚です。

`pnpm build:current-cases` が印刷セット・組立データ・台帳を生成します。`pnpm render:viewer-posters` で画像を更新し、`pnpm check:current-cases` と `pnpm test:current-cases` で照合します。印刷形状を変更したのは蓋の前後縁・左右縁の2形状4枚です。完全なセットには11 STL・23点と、脚・連結パネルのSTEPを除き、前後の底板や縁を組立位置ごとに収めた12 STEPがあります。

`production_approved` は `false` のままです。ソフトウェア検査のみで、スライス・実機での閉蓋・荷重・運搬は未確認です。作業ルールは[AGENTS.md](AGENTS.md)にあります。
