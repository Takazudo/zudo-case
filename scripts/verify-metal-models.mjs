// Run after pnpm build with Playwright on NODE_PATH, as for verify-case-viewer.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { models } from "../src/navigation/metal-models.js";
import { startStaticServer } from "./lib/static-server.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.env.METAL_EVIDENCE || ".cache/metal-browser";
mkdirSync(out, { recursive: true });
const site = await startStaticServer({ root: process.env.METAL_SITE || "dist" });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--enable-unsafe-swiftshader"],
});
const results = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1040 },
  });
  page.setDefaultTimeout(45000);
  const assets = [];
  page.on("request", (req) => {
    if (req.url().includes("/models/")) assets.push(req.url());
  });
  for (const { key, owner } of models) {
    const url = site.origin + "/docs/" + owner + "/";
    assets.length = 0;
    await page.goto(url + "files/");
    const downloads = await page
      .locator('main a[href*="/downloads/"]')
      .evaluateAll((links) => links.map((e) => new URL(e.href).pathname));
    assert.ok(downloads.length);
    for (const path of downloads) {
      const res = await page.request.get(site.origin + path);
      assert.ok(
        res.ok() && (await res.body()).equals(readFileSync("public" + path)),
        path,
      );
    }
    await page.goto(url + "preview/");
    const stage = page.locator('.zcd-stage[data-stage-phase="ready"]');
    await stage.waitFor();
    assert.equal(assets.length, 2);
    assert.ok(assets.every((url) => url.includes((key === "10box-metal" ? "/models/exposed-rail/10box-metal/" : "/models/exposed-rail-02/" + key + "-metal/"))));
    const panel = stage.locator(".zcd-stage__filters");
    for (const name of ["アルミ板", "PA12"]) {
      const button = panel.getByRole("button", { name, exact: true });
      await button.focus();
      await page.keyboard.press("Enter");
      await panel.locator("button[aria-pressed=false]").waitFor();
      await page.keyboard.press("Enter");
      await panel
        .locator("button[aria-pressed=false]")
        .waitFor({ state: "hidden" });
    }
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForFunction(
        (t) => document.documentElement.dataset.theme === t,
        theme,
      );
      for (const width of [1440, 390, 1023, 1024]) {
        await page.setViewportSize({ width, height: 1040 });
        const visiblePanel = await panel.isVisible();
        if (visiblePanel !== (width === 1440 || width === 1023)) {
          await stage.locator(".zcd-stage__header button").first().click();
        }
        await stage.getByRole("application").press("f");
        await stage.evaluate((e) => e.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(800);
        await stage.getByRole("application").press("f");
        await page.waitForTimeout(550);
        const metrics = await stage.evaluate((e) => {
          const c = e.querySelector("canvas"),
            s = getComputedStyle(e),
            h = getComputedStyle(document.querySelector("header"));
          const nav = [...document.querySelectorAll("nav[data-sidebar-context]")].find(n => n.clientWidth > 0);
          const selected = nav.querySelectorAll('a[aria-current="page"]');
          const row = [...nav.querySelectorAll('a[aria-current="false"]')].find(a =>
            a.pathname === location.pathname.replace("/preview/", ""));
          return {
            selection: selected.length,
            row: row && [row.clientWidth, row.scrollWidth, row.clientHeight],
            headerPadding: h.padding,
            focus: getComputedStyle(e.querySelector('[role="application"]')).outline,
            overflow: document.documentElement.scrollWidth - innerWidth,
            canvas: [c.width, c.height],
            width: s.width,
            height: s.height,
            margin: s.margin,
            padding: s.padding,
            fg: s.color,
            bg: s.backgroundColor,
            header: h.height,
          };
        });
        assert.equal(metrics.selection, 1);
        assert.ok(metrics.row[0] > 0 && metrics.row[0] >= metrics.row[1]);
        assert.equal(metrics.overflow, 0);
        assert.ok(metrics.canvas.every((n) => n > 0));
        const file = key + "-" + width + "-" + theme + ".jpg";
        await page.screenshot({ path: out + "/" + file, quality: 82 });
        const result = {
          key,
          theme,
          viewport: width,
          file,
          downloads,
          path: new URL(page.url()).pathname,
          ...metrics,
        };
        console.log(JSON.stringify(result));
        results.push(result);
      }
    }
    await page.setViewportSize({ width: 1440, height: 1040 });
  }
  const registry = JSON.parse(readFileSync("project/metal-r03.json"));
  for (const model of models.filter(m => m.registry)) {
    const spec =
      registry.models[
        model.key === "10box-metal" ? model.key : model.key + "-metal"
      ];
    await page.goto(
      site.origin + registry.preview.path + "#" + spec.preview_fragment,
    );
    await page
      .locator(
        'body[data-ready="' + (model.key === "3u84" ? 2 : model.slot) + ":" + spec.assembly_solids + '"]',
      )
      .waitFor();
    console.log("Legacy fragment", spec.preview_fragment, spec.assembly_solids);
  }
} finally {
  writeFileSync(out + "/measurements.json", JSON.stringify(results, null, 2));
  await browser.close();
  await site.close();
}
