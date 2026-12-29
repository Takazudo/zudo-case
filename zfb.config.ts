import { models } from "./src/navigation/metal-models.js";
import { defineConfig } from "zfb/config";
import { zudoDoc } from "@takazudo/zudo-doc/config";

// Official scaffold supplies its package pins, routes, and base CSS at setup time.
// This file owns only the documentation project's settings.
export default defineConfig(
  zudoDoc({
    themePack: "graphite",
    siteName: "ZUDO CASE",
    siteDescription: "モジュール用ケースの独立した設計系列（金属ケース、zudo-block-v2-7U40HP、10BOX-v2、2WAY実験設計、アクリルケース試作）と共通部品の設計・検証・発注準備。採用仕様と製作データの状態を分けて管理する。",
    defaultLocale: "ja",
    locales: {},
    base: "/",
    entryDocSlug: "overview/start",
    noindex: true,
    siteUrl: "https://zudo-case.zudolab.dev",
    logo: "/img/zudo-case-logo.svg",
    favicon: {
      svg: "/favicon.svg",
      ico: "/favicon.ico",
      png32: "/favicon-32x32.png",
      png16: "/favicon-16x16.png",
    },
    metaTags: {
      description: true,
      keywords: false,
      ogImage: "/img/social-card.png",
      ogSiteName: true,
      twitterCard: "summary_large_image",
    },
    githubUrl: false,
    editUrl: false,
    cjkFriendly: true,
    sidebarResizer: true,
    sidebarToggle: true,
    tocToggle: true,
    imageEnlarge: true,
    assetViewer: true,
    assetViewerIndex: true,
    chromeBindingsModule: "./src/chrome-bindings.js",
    dynamicPageTransition: false,
    docHistory: false,
    docMetainfo: false,
    headerNav: [
      {
        label: "ケース", path: "/docs/overview/start", categoryMatch: "overview",
        children: [
          ...models.map(({label, owner}) => ({label, path: "/docs/" + owner, categoryMatch: owner})),
          { label: "金属ケースの比較・共通作業", path: "/docs/metal-case", categoryMatch: "metal-case" },
          { label: "zudo-block-v2-7U40HP", path: "/docs/printed-5mm", categoryMatch: "printed-5mm" },
          { label: "10BOX-v2", path: "/docs/tenbox-v2", categoryMatch: "tenbox-v2" },
          { label: "2WAY", path: "/docs/two-way", categoryMatch: "two-way" },
          { label: "アクリルケース試作", path: "/docs/acrylic-case", categoryMatch: "acrylic-case" },
          { label: "自宅造形の細枠案", path: "/docs/fdm-guard", categoryMatch: "fdm-guard" },
        ],
      },
      { label: "共通部品", path: "/docs/shared", categoryMatch: "shared" },
      { label: "開発・保守", path: "/docs/development", categoryMatch: "development" },
      { label: "アーカイブ", path: "/docs/archive", categoryMatch: "archive" },
      { label: "画像・図", path: "/files", versioned: false },
    ],
    headerRightItems: [
      { type: "component", component: "theme-toggle" },
      { type: "component", component: "search" },
    ],
  }),
);
