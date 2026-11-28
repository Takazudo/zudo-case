# 10BOX-v2（2 × 3U60HP）

現行版は**10BOX-V2-FEEDBACK-R02**です（2026-11-29のユーザー指示）。この系列は最新版だけを公開します。

- 現行の台帳：`../../project/tenbox-v2/current.json`（部品一覧・数量・出典・ハッシュ・検証範囲）
- 保存パッケージ：`current/package/10box-v2-feedback-r02.zip`（受領時のバイト列。`source/`で変更10枚を再生成できる）
- 継続使用する部品の入力：`current/retained/`（天板・8mmスペーサー・スタンド。元の場所・コミット・ハッシュは台帳に記録）
- 生成：`python3 scripts/build-current-cases.py`（`--check`で照合）。完全な印刷セット、組立データ、台帳を作る
- 読み物：`src/content/docs/tenbox-v2/`

ソフトウェア検査は製造承認ではありません。`production_approved`は`false`です。作業ルールは[AGENTS.md](AGENTS.md)。
