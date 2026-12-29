// pnpm build && pnpm prepare:worker-assets, then run with Playwright on NODE_PATH.
// --fixture intercepts only the test server. Default mode always requires real assets.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { startStaticServer } from "./lib/static-server.mjs";
import { PRODUCTION_PREVIEW_ORIGIN as preview } from "./lib/preview-origin.mjs";
import { hashes, fixture } from "../tests/fdm-guard-ui-fixture.mjs";
import { selection } from "../public/previews/fdm-guard-01/contract.js";
const { chromium } = createRequire(import.meta.url)("playwright");
const synthetic = process.argv.includes("--fixture"),
  out = process.env.FDM_PROOF;
if (out) mkdirSync(out, { recursive: true });
const docs = "https://zudo-case.zudolab.dev",
  url = preview + "/previews/fdm-guard-01/index.html";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--enable-unsafe-swiftshader"],
});
const hosts = new Map([
  [docs, await startStaticServer({ root: "dist" })],
  [
    preview,
    await startStaticServer({
      root: "dist-preview",
      routes: synthetic ? fixture() : {},
    }),
  ],
]);
const failures = [];
const verified = new Map();
async function downloads(page) {
  const links = await page
    .locator("#parts a[download]")
    .evaluateAll((links) => links.map((a) => [a.href, a.dataset.sha256]));
  for (const [href, hash] of links) {
    const source = new URL(href);
    assert.equal(source.origin, preview);
    if (!verified.has(href)) {
      const response = await fetch(hosts.get(preview).origin + source.pathname);
      assert.equal(response.status, 200, href);
      const bytes = await response.arrayBuffer();
      assert.ok(bytes.byteLength > 0, href);
      verified.set(
        href,
        createHash("sha256").update(new Uint8Array(bytes)).digest("hex"),
      );
    }
    if (hash != null) assert.equal(verified.get(href), hash, href);
  }
}
async function ready(page, hash, version, mode = "seat") {
  const s = selection(hash);
  const expected = [
    s.key,
    s.lidMm,
    version ?? (s.reference ? "before" : "after"),
    mode,
  ].join("/");
  await page.waitForFunction(
    (expected) =>
      document.querySelector("canvas")?.dataset.ready === expected ||
      document
        .querySelector("output")
        ?.textContent.startsWith("表示できません"),
    expected,
  );
  assert.equal(
    await page.locator("canvas").getAttribute("data-ready"),
    expected,
    await page.locator("output").textContent(),
  );
  assert.deepEqual(
    await page.locator("select").evaluateAll((all) => all.map((x) => x.value)),
    [s.material, s.id, String(s.lidMm)],
  );
  const count = await page.locator("canvas").evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(c, 0, 0, 128, 128);
    return ctx
      .getImageData(0, 0, 128, 128)
      .data.filter((v, i) => i % 4 === 3 && v > 0).length;
  });
  assert.ok(count > 40 && count < 16384, expected + " pixels " + count);
}
async function capture(page, key) {
  const info = await page.evaluate(() => {
    const measure = (e) =>
      e && [
        e.clientWidth,
        e.clientHeight,
        getComputedStyle(e).fontSize,
        getComputedStyle(e).color,
        getComputedStyle(e).padding,
      ];
    const buttons = Array.from(
      document.querySelectorAll("button,select"),
    ).filter(
      (e) =>
        e.clientWidth &&
        e.getBoundingClientRect().right > 0 &&
        e.getBoundingClientRect().left < innerWidth,
    );
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      title: measure(document.querySelector("h1")),
      stage: measure(document.querySelector("canvas")),
      button: measure(buttons[0]),
      clipped: buttons
        .filter(
          (e) =>
            e.getBoundingClientRect().right > innerWidth + 1 ||
            e.getBoundingClientRect().left < 0 ||
            e.scrollWidth > e.clientWidth + 1,
        )
        .map((e) => e.innerText),
    };
  });
  console.log(key, JSON.stringify(info));
  assert.equal(info.overflow, 0);
  assert.deepEqual(info.clipped, []);
  if (out) await page.screenshot({ path: out + "/" + key + ".png" });
}
try {
  for (const width of [390, 1440, 899, 900])
    for (const colorScheme of ["light", "dark"]) {
      const context = await browser.newContext({
        locale: "ja-JP",
        colorScheme,
        viewport: { width, height: width === 390 ? 844 : 900 },
        hasTouch: width === 390,
      });
      context.setDefaultTimeout(30000);
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url()),
          host = hosts.get(u.origin);
        if (!host) {
          failures.push(u.href);
          return route.abort();
        }
        const response = await route.fetch({
          url: host.origin + u.pathname + u.search,
        });
        if (!response.ok()) failures.push(u.href + " " + response.status());
        await route.fulfill({ response });
      });
      const p = await context.newPage(),
        suffix = "-" + width + "-" + colorScheme;
      p.on("pageerror", (e) => failures.push(e.message));
      if ([390, 1440].includes(width) && colorScheme === "light") {
        await p.goto(docs + "/docs/acrylic-case/");
        if (width === 390) {
          await p
            .getByRole("button", { name: "サイドバーを開く", exact: true })
            .click();
          await p
            .locator(
              "aside[data-zd-mobile-sidebar] nav[data-sidebar-context] > button",
            )
            .click();
          await p.getByRole("button", { name: "「ケース」を展開" }).click();
          await p
            .locator('aside[data-zd-mobile-sidebar] a[href="/docs/fdm-guard"]')
            .click();
        } else {
          await p
            .locator(
              'header a[data-nav-category="overview"][aria-haspopup=true]',
            )
            .focus();
          await p.locator("header a[data-nav-category=fdm-guard]").click();
        }
        await p.waitForURL(/fdm-guard/);
        await p.locator("[data-open-search]:visible").first().click();
        await p.locator("[data-search-input]:visible").fill("細枠");

        await p.waitForFunction(
          () =>
            /\d+ 件/.test(document.body.innerText) &&
            document.body.innerText.includes("金属とアクリルの12仕様"),
        );
        await p.keyboard.press("Escape");
        if (width === 1440) {
          await p.locator('button[aria-label^="外観"]:visible').first().click();
          await p.getByText("ダーク", { exact: true }).first().click();
          await p.waitForFunction(
            () =>
              getComputedStyle(document.querySelector("h1")).color ===
              "rgb(224, 227, 230)",
          );
          await p.getByText("システム", { exact: true }).first().click();
          await p.keyboard.press("Escape");
        }
      }
      await p.goto(docs + "/docs/fdm-guard/");
      const links = await p
        .locator('main a[href^="' + url + '#"]')
        .evaluateAll((all) => all.map((a) => a.href));
      assert.deepEqual(links.sort(), hashes.map((h) => url + h).sort());
      await capture(p, "index" + suffix);
      await p.goto(docs + "/docs/fdm-guard/files/");
      await capture(p, "files" + suffix);
      await p.goto(docs + "/docs/fdm-guard/preview/");
      const iframe = p.locator("main iframe");
      assert.equal(await iframe.getAttribute("src"), url);
      await iframe.scrollIntoViewIfNeeded();
      await ready(
        await iframe.elementHandle().then((e) => e.contentFrame()),
        hashes[0],
      );
      await capture(p, "frame" + suffix);
      await p.goto(url + hashes[0]);
      await ready(p, hashes[0]);
      await capture(p, "viewer" + suffix);
      if (width === 390 && colorScheme === "light") {
        await p.locator("canvas").focus();
        await p.keyboard.press("ArrowLeft");
        await p.locator("[value=before]").tap();
        await ready(p, hashes[0], "before");
        await p.selectOption("#lid", "50");
        await ready(p, hashes[1]);
        await p.goBack();
        await ready(p, hashes[0]);
        await p.selectOption("#material", "acrylic");
        await ready(p, "#acrylic_7u40-metal_30");
        await p.selectOption("#model", "tenbox-v2");
        await ready(p, "#acrylic_tenbox-v2_30");
        await p.goBack();
        await ready(p, "#acrylic_7u40-metal_30");
      }
      if (width === 1440 && colorScheme === "light") {
        for (const hash of hashes) {
          await p.goto(url + hash);
          await ready(p, hash);
          const ref = selection(hash).reference;
          assert.equal(await p.locator("[value=after]").isVisible(), !ref);
          assert.equal(
            (await p.locator("#parts a[download]").count()) > 0,
            !ref,
          );
          const camera = () => p.locator("canvas").getAttribute("data-camera");
          const current = await camera();
          assert.ok(current);
          if (out && hash.endsWith("_30"))
            await p.screenshot({ path: out + "/" + hash.slice(1) + ".png" });
          if (!ref) {
            await downloads(p);
            assert.match(await p.locator("#metrics table").innerText(), /%/);

            await p.click("[value=before]");
            await ready(p, hash, "before");
            assert.equal(await camera(), current);
            if (out && hash.endsWith("_30"))
              await p.screenshot({
                path: out + "/" + hash.slice(1) + "-before.png",
              });
            await p.click("[value=after]");
            await ready(p, hash);
          }
          for (const mode of ["upper", "lower"]) {
            await p.click("[value=" + mode + "]");
            await p.waitForFunction(
              () =>
                !document.querySelector("img").hidden &&
                document.querySelector("img").naturalWidth > 0,
            );
          }
          console.log("checked", hash);
        }
        await p.goto(url + hashes[0]);
        await ready(p, hashes[0]);
        for (const mode of ["body", "explode", "corner"]) {
          await p.click("[value=" + mode + "]");
          await ready(p, hashes[0], "after", mode);
          if (out) await p.screenshot({ path: out + "/mode-" + mode + ".png" });
        }
        await p.locator("#parts summary").first().click();
        for (const [i, mode] of ["front", "back"].entries()) {
          await p.locator("#parts button").nth(i).click();
          await ready(p, hashes[0], "after", mode);
          if (out) await p.screenshot({ path: out + "/mode-" + mode + ".png" });
        }
        // Chromium cancels downloads on intercepted routes. Click on the same preview build over loopback.
        const local = await browser.newPage({ locale: "ja-JP" });
        await local.goto(
          hosts.get(preview).origin + new URL(url).pathname + hashes[0],
        );
        await ready(local, hashes[0]);
        await local.locator("#parts summary").first().click();
        const download = local.waitForEvent("download");
        await local.locator("#parts a[download]").first().click();
        assert.equal(await (await download).failure(), null);
        await local.close();
        await p.goto(url + "#invalid");
        await p.getByText(/無効な比較条件/).waitFor();
        assert.ok(await p.locator("canvas").isHidden());
        if (synthetic) {
          await p.route("**/piece.glb", (route) =>
            route.fulfill({ status: 404 }),
          );
          await p.goto(url + hashes[0]);
          await p.getByText(/表示できません/).waitFor();
          assert.ok(await p.locator("canvas").isHidden());
        }
      }
      await context.close();
    }
  assert.deepEqual(failures, []);
  console.log(synthetic ? "FIXTURE only" : "REAL", "32 conditions checked");
} finally {
  await browser.close();
  for (const h of hosts.values()) await h.close();
}
