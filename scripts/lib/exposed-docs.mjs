import { readFileSync } from "node:fs";
const json = (p) => JSON.parse(readFileSync(p));
const data = json("project/exposed-rail.json");
const pending =
  "設計候補です。スライス・実造形・現物の嵌合・強度・輸送試験は未実施です。未見積・製造未承認です。";
const lid =
  "浅蓋30 mm・深蓋50 mmは厚さ2 mmのモジュールパネル表面から天板内面までの距離です。蓋は自宅造形で、分割天板は台形の継ぎ手でつなぎます。上から載せる方式で、ロックはありません。";
const floorFit =
  "前後の底板は各336.8 × 154 × 5 mmです。平置きで0.01°ずつ回して照合した範囲では、317 × 290 mmに収まりません。長辺を接地させて41.70°回すと投影は約254.79 × 227.78 mm、高さ154 mmです。これは投影の比較だけです。接地の安定性、サポート、反り、シート端の制約は未確認です。";
const fit =
  "H2Dで造形実績のある317 × 290 × 5 mmの天板を基準に、蓋部品の投影を指定姿勢で照合しました。10BOX天板の余白は0 mmです。lid-placement.jsonの回転と移動を適用し、使用シートの端と隅、ブリムの余地をスライサーで確認してください。3MFは含みません。";
const common =
  "10BOXの2機種は高さごとに同じ蓋77点を使います。天板は317 × 290 × 5 mm、着座位置はZ80。左右壁の高さは45.131 / 65.131 mm、前後壁は49.381 / 69.381 mmです。底の段差は36 mm、スタンドの前後長は264 mmです。";
const slot =
  "下側長穴はねじの調整範囲を保つため左右各4か所を幅5.5 × 全長10.5 mm（Z12.95〜23.45）としました。軸の中心はZ18.20です。26 mm角の脚座を四隅に設け、側板下端より1 mm出しています。側板との隙間は2 mm以上、座金とは3.5 mm以上です。ゴム脚の寸法と固定方法は未定です。";
const controls =
  "シーンで本体、浅蓋・深蓋を載せた状態、蓋単体、分解表示を切り替えます。ドラッグで回転、ホイールやピンチで拡縮します。部品を選ぶとIDと区分を確認できます。表示域にフォーカスして F キーを押すと全体が収まります。色と分解距離は識別用です。";
const readme =
  "body.stepにlid-30.stepかlid-50.stepを重ねます。単位はmm、上は+Zです。BOM.csvは配置ごと、quantities.csvは原型ごとの数量です。lid_mmの0が本体で、30と50は択一です。ねじ頭と軸を分けて表示している場合は一組で1本です。";
export function syncCandidates(models, emit) {
  for (const { key, owner, label } of [
    ...models,
    ...["printed-5mm", "tenbox-v2"].map((owner) => ({
      key: owner,
      owner,
      label: json("project/" + owner + "/current.json").display_name,
    })),
  ]) {
    const printed = ["printed-5mm", "tenbox-v2"].includes(key);
    const id = key === "10box-metal" || printed ? key : key + "-metal";
    const m = data.models[id];
    const revision = m.revision;
    const ten = key.includes("box");
    const files = printed ? "print-files" : "files";
    const dir = "src/content/docs/" + owner;
    const page = (slug, description, ...blocks) => {
      const old = readFileSync(dir + "/" + slug + ".mdx", "utf8");
      const front = old
        .split("\n---\n")[0]
        .replace(
          /^description:.*$/m,
          "description: " +
            JSON.stringify(label + "の" + description + "。" + revision),
        );
      emit(
        dir,
        slug + ".mdx",
        [
          front + "\n---",
          "{/* GENERATED: node scripts/sync-metal-models.mjs */}",
          "**" + revision + "**",
          ...blocks,
        ].join("\n\n") + "\n",
      );
    };
    const intro = ten
      ? common
      : printed
        ? slot
        : key.startsWith("3u")
          ? "短辺は上と下に各1個の中央タブを置き、下側を底のL金具に通します。レールと独立して固定し、縦角にはL金具を使いません。" +
            (key === "3u60"
              ? "前後板の固定位置は中心から左右56.1 mmです。"
              : "")
          : "3U＋3U＋1Uを同一平面に配置します。レールと基板の軸を保ち、四方の壁を低くしてレールを露出させます。";
    const detail = ten
      ? "側面の8 mmは基板外面から取付面までのスペーサー寸法です。レール端と本体前後内面は" +
        (printed ? "8.333" : "8.833") +
        " mm、蓋中央合わせで位置決め段とレールの最短は3.583 mmです。片側の移動余裕は左右" +
        (printed
          ? "1.50 mm、前後0.95 mm。前後板の下端を底板の閉じた長穴に差し込みます。前板と前底板には6領域で計5.09213 mm³の重なりが残り、実際の嵌合は未確認です。"
          : "0.40 mm、前後0.35 mm。蓋はガードより左右各0.4 mm張り出し、前後は各0.1 mm内側です。四隅のゴム脚は付けずスタンドで支えます。左右前下タブは上縁全体をZ59.5に下げ、R1.5と長穴を残します。")
      : "レール端のねじとレールの表示形状には重なりがあります。";
    const washer =
      "外座金は自宅造形の樹脂製で、穴径5.5 mm、厚さ1 mm、通常は外径15 mmです。" +
      (printed
        ? "本体も蓋も外径15 mmを使います。"
        : "本体の" +
          m.small_washers +
          "か所だけ外径12 mmです。6機種計34か所で周囲の別の造形部品まで外周から1 mm以上を確保します。" +
          (ten
            ? "真円と下タブの最短距離は設計軸で約1.326 mmです。"
            : "四方の壁を1.5 mm延ばして取付軸と座面を分け、板端に5 mmかぶるガードを座金の上でも切り欠かずに通します。設計軸での真円とガードの隙間は約1.311 mmです。"));
    const dims = [
      "| 組立座標・配置数 | 値 |",
      "|---|---:|",
      "| 本体上縁 Z | " + m.wall_top_mm + " mm |",
      "| モジュールパネル面 Z | " + m.panel_z_mm + " mm |",
      "| 天板内面 Z（浅 / 深） | " + m.roof_inside_mm.join(" / ") + " mm |",
      "| 配置数（本体 / 浅蓋 / 深蓋） | " +
        [0, 30, 50].map((d) => m.placements[d]).join(" / ") +
        " |",
    ].join("\n");
    const registry = printed && json("project/" + key + "/current.json");
    const links =
      "[3Dで確認する](./preview.mdx) ／ [部品とファイル](./" + files + ".mdx)";
    page(
      "index",
      "設計と組立寸法",
      intro,
      links,
      dims,
      lid,
      detail,
      washer,
      pending,
    );
    page(
      "preview",
      "本体と2種類の蓋",
      '<ModelStage src="' +
        m.stage +
        '" id="' +
        owner +
        '" title="' +
        label +
        '" height="clamp(24rem, 62svh, 36rem)" lang="ja" />',
      controls,
      ...(printed
        ? [
            '<PreviewLink path="' +
              registry.preview.path +
              '">深蓋の組立を別タブで開く</PreviewLink>',
          ]
        : []),
      "[部品とファイル](./" + files + ".mdx)",
    );
    const rows = printed
      ? [
          "## 自宅造形する原型",
          "quantities.csv の home_print が1の行が print-parts.csv の対象です。機能を示す role とは別に判定します。",
          ten
            ? "本体42点に8 mmスペーサー8点を含み、浅蓋・深蓋のいずれか21点を加えて計63点です。"
            : "本体56点にはシム16点と内座金8点を含みます。フレーム用の8 mmスペーサー10点は別途用意します。浅蓋・深蓋のいずれか38点（シム・内座金各8点を含む）を加えて計94点です。",
          "| 組立 | STL | 数量 |\n|---|---|---:|\n" +
            registry.print_catalogue
              .map(
                (p) =>
                  "| " +
                  (p.lid_mm ? p.lid_mm + " mm" : "本体") +
                  " | `" +
                  p.stl.member +
                  "` | " +
                  p.print_quantity +
                  " |",
              )
              .join("\n"),
        ]
      : [
          "板のDXFとholes.csvは板の正面図の左下原点です。前後板はX/Z、側板はY/Z、底板はX/Yです。",
        ];
    page(
      files,
      "部品と設計ファイル",
      '<PreviewLink path="' +
        m.download.path +
        '">組立STEP・部品STEP／STL・数量表（ZIP）</PreviewLink>',
      "SHA-256 `" + m.download.sha256 + "`",
      readme,
      washer,
      ...rows,
      fit,
      ...(ten && printed ? [floorFit] : []),
      pending,
    );
    if (printed) {
      page(
        "assembly",
        "組立順",
        links,
        "前後板の下端を底板の受け穴に合わせ、側板と底板をL金具で固定します。レール・基板の取付軸とスペーサーを確認してから蓋を載せます。",
        detail,
        washer,
        readme,
        pending,
      );
      page(
        ten ? "design-and-validation" : "design",
        "寸法と確認範囲",
        intro,
        dims,
        lid,
        detail,
        pending,
      );
      if (ten) page("printing", "造形姿勢", links, fit, floorFit, common, pending);
      else
        page(
          "ventilation",
          "側板の開口",
          links,
          "側板の通気開口はねじの可動範囲と分けて配置しています。開口形状は左右板のSTEPで確認できます。通風性能と温度上昇は未測定です。",
          slot,
          pending,
        );
    }
  }
}
