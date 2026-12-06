# 会話中のユーザー指定・測定（抜粋）

これは会話全文のエクスポートではありません。発言順を保った関連抜粋です。個々の発言時刻は付与していません。サイト整理日は2026-09-24です。

## U01 — 製品の優先順位
「このケース考案のために重要な要素は価格と最低限の安全性。」
「可能であれば一枚板の組み合わせ＋ガードが利便性が高く、価格も抑えられそう」

## U02 — 外観、材料、在庫
「この商品自体が嗜好品であるため、ある程度の見た目の良さが必要」
「鉄板については、最初に提示してもらったものだとアルミが望ましい」
「アルマイト加工をした場合は黒にしたい」
「20x20x16 を大量にzudo-block用に所持しており、可能であればこれを使用したい」

## U03 — レールを独立させる
「エンクロージャとの間に5mm高のナイロンワッシャーを使用し、レールだけが分離出来る構造」
これは既存構造の説明。後のU06により新ケースのスペーサーは8mmへ変更。

## U04 — 積層・PCB厚
「3U fixer / 3U fixer padder / rail / 3U fixer padder / 3U fixer」
「PCB 1.6mm depth.」
ネジ頭は一度1mmで仮置きしたが、次の実測で更新。

## U05 — ネジ頭と金具の実測
「1.3-1.4mmであるため、1.4mmであると考慮」
「こちらは実測、2mm。ただしL字ブラケット自体が微妙に曲がってる可能性があるため2mm強ぐらいで考えた方が良い」

## U06 — 8mm案と３機種
「8mm案で。」
「3U3U1Uの40HP版、そして3U3U1Uの60HP版 も合わせて検討する」
「今回のケースで実は最も利便性が高いのは3U3U1U 40HPのケース」
「レールから前後パネルまでの余裕がありすぎること。ここはおそらく8mm程度で十分」

## U07 — 長穴の意図
「ネジ穴を正円としていないのは、穴位置の公差を考慮してのこと」
「ねじをしめるときの固定に頼って素材の誤差を吸収したい考え」
これは採用意図。R6ファイルが丸穴のままというデータ状態とは別。

## U08 — 薄型の本体ガード
「これらパーツはほぼ装飾用途と、ケース自体が他を傷つけないようにするため」
「この黒部分の幅も最低限継ぎ目を守れれば良い」
R3の1.2mm見積画面を提示し、「激安になった」。画面合計2,264円。

## U09 — 蓋は単純に
「our lid is the simple, original 10BOX style lid, but if the user want to take this to outdoors, they use that band things.」
「all right. so we'll do this plan. so, the final case lid style will be the simple original 10box style one.」
M3補助固定・回転ロック・スライドロックは最終案に含めない。

## U10 — 費用の対象
「レール部分は別途作っているのでこの計算に含める必要は無い」

## U11 — 引継ぎ
「zudo-doc based organized doc set」
「作ってもらったらあとはこっちでDLして整えるからその形でヨロシク」


## 2026-10-26 / 7U40 一式準備への移行

追加の有料小型片注文は費用がかかるため行わず、R2の固定耳付きt1ガード・溝1.70mm・小さい角丸押さえとM5蓋を含む一式を準備する。黒ASA座金は家庭で失敗・調整・再印刷できる部品で、供給セット準備のゲートにしない。素材の質感と接着自体は良好、緩い嵌合は不満。将来の擦れ/剥がれは懸念であり長期破損観測ではない。内側保護材に伴う長穴延長、薄い縁、固定耳とR2の押さえを採用する。注文・支払い・量産承認は別のユーザー判断。旧NEXT-ORDERと小型片先行指示はこの改訂では superseded。

## 2026-12-06 / R11-BUILD-FEEDBACK-04 の現物を組んだ結果

注文した R11-04 の部品が届き、組立を試した上でのユーザー報告。観測と要望を区別して残す。

観測（現物）:
- 左右の長い3DP部品4個（側面の上辺・下辺）が曲がり、造形品質が良くなかった。JLC3DPからこの形状は高リスクと警告されていた。「The problem seems to be the long and thin shape. everything else was a good quality」。同じ厚さでも短い部品と複雑な角の部品は問題なかった。
- 蓋はほぼ問題なし。左右の逃げの横に残る幅の狭い小片4箇所は不要に見える。
- 組立が難しい。「each parts can be combined with complex way ... we'll face "Oh, how can I build this?" at the final phase」。

要望・方針:
- 上端のネジ穴はL字金具がなくネジとナットで締めるだけなので、長穴ではなくM5が通る丸穴にする。
- 長い部品は厚くする案（内側に余裕がある）、中央に穴を設けて2分割する案。他の案も歓迎。他の3DP部品もより丈夫な形状にしたい。
- 角の部品を先に付け、残りの辺の部品を後から付けられる形にしたい。「we can tighten those with screws and nuts. so we don't need to connect those by complex rules」。

これに対する設計提案が `engineering/r12-build-feedback-01/`（R12-BUILD-FEEDBACK-01）。提案であり、現行の指定は R11-BUILD-FEEDBACK-04 のまま。採用はユーザー判断。


### 2026-12-06 追記 / R12 提案への回答

R12-BUILD-FEEDBACK-01 の最初のプレビューを見た上でのユーザー判断。

- ネジの長さは制約にしない。「screw lengths do not need to be cared. it's just what I buy for the proper length screws」。
- 金属ケースは試作なので、アルミ板は変更してよい。「this product is prototype, so we can update the metal board here」。
- 長い部品は、今回は2分割せず一体のまま試す。2分割案は後の試作で検討する候補として GitHub issue に残す（Takazudo/zudo-case#159）。
- アルミ板の上端の長穴も丸穴にする。次回の発注はその板で行う。「update the top edge tall holes into circle holes ... we'll order with it next time」。
- ワッシャーは発注しない（自宅印刷のまま）。L字ライナーも自宅で印刷する。内側だけに入る部品で、外観の品質は不要。

これを受けて R12-BUILD-FEEDBACK-01 を更新した（外皮3 mm、壁4枚の上端8箇所を丸穴、ライナーは自宅印刷）。ネジを長くする案はCAD上で試し、側板の縦角・上段でレール側のPCBに当たるため採らず、M5×12のまま金具側のナットを薄ナットにした。これは設計側の選択で、ユーザーの確認は未了。
