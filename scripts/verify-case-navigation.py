"""Exercise live case navigation in Chromium; SITE_URL points at a running site."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from urllib.parse import urljoin, urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get("SITE_URL", "http://localhost:4391").rstrip("/")
OUT = Path(os.environ.get("CASE_NAV_EVIDENCE", ROOT / ".cache/case-navigation-browser"))
OUT.mkdir(parents=True, exist_ok=True)
ROUTES = json.loads((ROOT / "project/doc-routes.json").read_text())
TENBOX_CURRENT = json.loads((ROOT / "project/tenbox-v2/current.json").read_text())
ARCHIVE_LANDING = re.compile(r"^archive/(?:[^/]+/)?index\.mdx$")
checks: list[str] = []
errors: list[str] = []


def check(name, passed):
    if not passed:
        raise AssertionError(name)
    checks.append(name)


def route_for(file):
    slug = file.removesuffix(".mdx").removesuffix("/index")
    return f"/docs/{slug}/"


def doc_link(scope, slug):
    return scope.locator(f'a[href="/docs/{slug}"], a[href="/docs/{slug}/"]')


def sidebar(page, width):
    if width < 1024:
        toggle = page.get_by_role("button", name="サイドバーを開く", exact=True)
        if toggle.count():
            toggle.click()
        scope = page.locator("aside[data-zd-mobile-sidebar] nav[data-sidebar-context]")
    else:
        scope = page.locator("nav[data-sidebar-context]:visible")
    expect(scope).to_have_count(1)
    expect(scope).to_be_visible()
    return scope


def nav_hrefs(scope):
    return scope.locator("[data-sidebar-tree-root] a[href]").evaluate_all(
        "links => links.map(a => new URL(a.href).pathname.replace(/\\/$/, ''))"
    )


def visit(page, route):
    response = page.goto(BASE + route, wait_until="networkidle")
    check(route + " HTTP 200", response is not None and response.status == 200)
    check(route + " no horizontal page overflow", page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))


def branch_row(scope, slug):
    return doc_link(scope, slug).locator("xpath=ancestor::*[@data-sidebar-row][1]")


def exercise_printed(page, width):
    # zudo-block-v2-7U40HP is latest-only: the current tree and no revision or archive rows.
    visit(page, "/docs/printed-5mm/")
    nav = sidebar(page, width)
    expected_top = ["printed-5mm/design"]
    for slug in expected_top:
        expect(doc_link(nav, slug)).to_have_count(1)
    check(f"{width} printed linked root", doc_link(nav, "printed-5mm").count() == 1)
    check(f"{width} initial Broaden absent at section ceiling", nav.locator("[data-sidebar-broaden]").count() == 0)
    for old in ["printed-5mm/p4-design", "printed-5mm/p5-design", "printed-5mm/p6-design", "printed-5mm/history"]:
        check(f"{width} printed sidebar omits superseded {old}", doc_link(nav, old).count() == 0)
    actual = nav_hrefs(nav)
    expected = [route_for(row["canonical"]).rstrip("/") for row in ROUTES["entries"] if row["owner"] == "printed-5mm"]
    check(f"{width} every current printed canonical link once", sorted(actual) == sorted(expected) and len(actual) == len(set(actual)))
    check(f"{width} printed sidebar has no archive link", not any(href.startswith("/docs/archive") for href in actual))
    page.screenshot(path=str(OUT / f"printed-current-{width}.png"), full_page=True)

    focus = branch_row(nav, "printed-5mm/design").locator("[data-sidebar-focus]")
    focus.focus()
    page.keyboard.press("Enter")
    expect(nav.locator("[data-sidebar-broaden]")).to_be_visible()
    checks.append(f"{width} keyboard focus narrows to the current design")
    nav.locator("[data-sidebar-broaden]").click()
    expect(nav.locator("[data-sidebar-broaden]")).to_have_count(0)
    check(f"{width} Broaden returns to printed root and stops", doc_link(nav, "printed-5mm").count() == 1)

    if width < 1024:
        nav.locator(":scope > button").click()
        menu = page.locator("aside[data-zd-mobile-sidebar]")
        case_toggle = menu.get_by_role("button", name="「ケース」を展開", exact=True)
        case_toggle.focus()
        page.keyboard.press("Enter")
        expect(menu.get_by_role("button", name="「ケース」を折りたたむ", exact=True)).to_have_attribute("aria-expanded", "true")
        for slug in ["metal-case", "printed-5mm", "tenbox-v2", "two-way", "acrylic-case", "fdm-guard"]:
            expect(doc_link(menu, slug)).to_have_count(1)
            expect(doc_link(menu, slug)).to_be_visible()
        checks.append("390 mobile keyboard menu exposes all case families and studies")
        page.screenshot(path=str(OUT / "mobile-case-menu-390.png"), full_page=True)
        doc_link(menu, "tenbox-v2").click()
        page.wait_for_url("**/docs/tenbox-v2*")
        check("390 mobile family navigation reaches tenbox-v2", urlparse(page.url).path.rstrip("/") == "/docs/tenbox-v2")
    else:
        case = page.locator('header a[data-nav-category="overview"][aria-haspopup="true"]')
        case.focus()
        expect(case).to_have_attribute("aria-expanded", "true")
        for section in ["metal-case", "printed-5mm", "tenbox-v2", "two-way", "acrylic-case", "fdm-guard"]:
            expect(page.locator(f'header [data-nav-item-dropdown] a[data-nav-category="{section}"]')).to_be_visible()
        checks.append("1440 keyboard focus opens case dropdown with all model and family links")
        page.keyboard.press("Escape")
        expect(case).to_have_attribute("aria-expanded", "false")
        checks.append("1440 Escape closes keyboard dropdown")


def exercise_sections(page, width):
    representatives = {
        "overview": "overview/start", "metal-case": "metal-case/status",
        "tenbox-v2": "tenbox-v2/printing", "two-way": "two-way",
        "acrylic-case": "acrylic-case/preview",
        "fdm-guard": "fdm-guard/preview",
        "shared": "shared", "development": "development/maintenance",
        "archive": "archive/metal-case",
    }
    for section, slug in representatives.items():
        visit(page, f"/docs/{slug}/")
        nav = sidebar(page, width)
        check(f"{width} {section} linked native root", doc_link(nav, section).count() == 1)
        check(f"{width} {section} current page owner", doc_link(nav, slug).get_attribute("aria-current") == "page")
        check(f"{width} {section} cannot broaden out of section", nav.locator("[data-sidebar-broaden]").count() == 0)
        check(f"{width} {section} only its own links", all(href == "/docs/" + section or href.startswith("/docs/" + section + "/") for href in nav_hrefs(nav)))
        if section in ["tenbox-v2", "development", "archive"]:
            page.screenshot(path=str(OUT / f"{section}-{width}.png"), full_page=True)
        if width >= 1024:
            owner = page.locator(f'header a[data-nav-category="{section}"]')
            check(f"{width} {section} header active owner", any(owner.nth(i).get_attribute("aria-current") == "page" or owner.nth(i).get_attribute("data-active") is not None for i in range(owner.count())))



FAMILIES = {
    "printed-5mm": json.loads((ROOT / "project/printed-5mm/current.json").read_text()),
    "tenbox-v2": TENBOX_CURRENT,
}
RETIRED_URLS = [
    "/downloads/current/7u40-5mm-no-corner-brackets-r01.zip",
    "/downloads/current/zudo-block-v2-7u40hp-p8-r01-full-set.zip",
    "/downloads/current/10box-v2-feedback-r03.zip",
    "/downloads/current/10box-v2-feedback-r03-full-set.zip",
    "/previews/printed-5mm-p6-lid-slots.html", "/previews/printed-5mm-p5-tab-joints.html", "/previews/printed-5mm-p3.html",
    "/previews/tenbox-v2-r8-lid-ledge-01.html", "/previews/tenbox-v2-r5.html",
    "/downloads/candidate/printed-5mm-p6-lid-slots.zip", "/downloads/candidate/printed-5mm-p6-lid-slots-h2d-3mf.zip",
    "/downloads/candidate/tenbox-v2-r8-lid-ledge-01-print.zip", "/downloads/candidate/10box-v2-lid-frontback-connected-r01.3mf",
    "/downloads/current/7u40-5mm-bottom-tabs-r01.zip", "/downloads/current/zudo-block-v2-7u40hp-p7-r01-full-set.zip",
    "/docs/archive/printed-5mm/p5/", "/docs/archive/tenbox-v2/r5/",
]


def exercise_origin(page, width):
    # Native ModelStage loads on the documentation origin. The standalone
    # compatibility link and downloads must still honor the preview origin.
    expected = os.environ.get("EXPECTED_PREVIEW_ORIGIN", BASE).rstrip("/")
    visit(page, "/docs/acrylic-case/preview/")
    acrylic = expected + "/previews/acrylic-case/glass-cyan.html"
    frame = page.locator("main iframe")
    expect(frame).to_have_count(1)
    check(f"{width} acrylic iframe origin", urljoin(BASE, frame.get_attribute("src")) == acrylic)
    link = page.get_by_role("link", name="全画面で開く", exact=True)
    check(f"{width} acrylic full page origin", urljoin(BASE, link.get_attribute("href")) == acrylic)
    frame.scroll_into_view_if_needed()
    expect(page.frame_locator("main iframe").locator("#scale span")).to_have_text(re.compile(r"mm"), timeout=90000)
    for project, registry in FAMILIES.items():
        visit(page, f"/docs/{project}/preview/")
        stage = page.locator('.zcd-stage[data-stage-phase="ready"]')
        expect(stage).to_have_count(1, timeout=90000)
        check(f"{width} {project} stage has a canvas", stage.locator("canvas").count() >= 1)
        link = page.locator('main a[href*="/previews/viewer/"]')
        expect(link).to_have_count(1)
        src = urljoin(BASE + "/", link.get_attribute("href"))
        check(f"{width} {project} compatibility preview URL", urlparse(src).path in (registry["preview"]["path"], registry["preview"]["path"] + "index.html"))
        check(f"{width} {project} preview origin", src.split("/previews/")[0] == expected)
        for label in ["浅蓋 30 mm", "深蓋 50 mm"]:
            button = stage.get_by_role("button", name=label, exact=True)
            button.focus()
            page.keyboard.press("Enter")
            expect(button).to_have_attribute("aria-pressed", "true")
        stage.get_by_role("application").press("f")
        check(f"{width} {project} no horizontal overflow with viewer", page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))
        page.screenshot(path=str(OUT / f"{project}-viewer-{width}.png"))
        visit(page, f"/docs/{project}/print-files/")
        href = page.locator('main a[href*="/downloads/current/"]').get_attribute("href")
        check(f"{width} {project} selected download origin", urljoin(BASE + "/", href) == expected + registry["downloads"]["full_set"]["path"])


def exercise_downloads(page):
    import hashlib
    for project, registry in FAMILIES.items():
        for kind, download in registry["downloads"].items():
            response = page.request.get(BASE + download["path"])
            body = response.body()
            check(f"{project} {kind} full GET 200", response.status == 200)
            check(f"{project} {kind} bytes and SHA-256", len(body) == download["bytes"] and hashlib.sha256(body).hexdigest() == download["sha256"])
        model = page.request.get(BASE + registry["preview"]["model"])
        check(f"{project} viewer model GET and SHA-256", model.status == 200 and hashlib.sha256(model.body()).hexdigest() == registry["preview"]["model_sha256"])
    for url in RETIRED_URLS:
        response = page.request.get(BASE + url)
        check(f"retired {url} is absent (404, no HTML fallback)", response.status == 404)


def exercise_metal_7u40(page, width):
    # Use the deployable standalone file so all scenes are exercised with
    # either docs origin, including the WebGL path in headless Chromium.
    preview = ROOT / "public/previews/r15-no-corner-brackets-01.html"
    page.goto(preview.as_uri() + "#top")
    page.wait_for_function("window.study && window.study.frames > 0")
    check(f"{width} R15 upper screw deep link", page.evaluate("study.scene") == "top")
    scenes = page.locator("#tabs button[data-view]").evaluate_all("buttons => buttons.map(b => b.dataset.view)")
    check(f"{width} R15 views", len(scenes) == 20 and {"bracket", "longspan", "rail", "foot", "washers"} <= set(scenes))
    for key in scenes:
        page.locator(f'#tabs button[data-view="{key}"]').click()
        check(f"{width} R15 {key} mesh view", page.evaluate(
            "key => study.scene === key && study.visibleParts.length > 0 && !document.getElementById('fail').textContent", key))
    page.evaluate("study.setView('bracket')")
    check(f"{width} R15 bracket section", page.evaluate("study.visibleParts.length") == 15)
    page.screenshot(path=str(OUT / f"r15-bracket-{width}.png"))
    page.evaluate("study.setView('washers')")
    check(f"{width} R15 bracket washers", page.evaluate("study.parts.filter(p => p.cat === 'washer').length") == 16)
    page.evaluate("study.setView('corner')")
    check(f"{width} R15 corner has no bracket, screw or washer", page.evaluate(
        "study.visibleParts.filter(p => ['brackets', 'hardware', 'washer'].includes(p.cat)).length === 0 && study.visibleParts.length > 0"))
    page.evaluate("study.setView('foot')")
    page.screenshot(path=str(OUT / f"r15-foot-{width}.png"))


def exercise_current_metal(page, width):
    for slug in ["design/lid-bands", "manufacturing", "manufacturing/bom",
                 "manufacturing/print-order", "verification/before-order"]:
        visit(page, f"/docs/metal-case/{slug}/")
        body = page.locator("main").inner_text()
        check(f"{width} {slug} selected revision", "EXPOSED-RAIL-02" in body)
        check(f"{width} {slug} excludes superseded guidance",
              all(old not in body for old in ("R15-NO-CORNER", "R6本体", "黒アルマイトのアルミ１枚")))
        if slug == "manufacturing/bom":
            row = page.locator("main tr").filter(has_text="3U60")
            expect(row).to_have_count(1)
            headings = row.locator("xpath=ancestor::table[1]").locator("thead th").all_inner_texts()
            for label, value in [("版", "EXPOSED-RAIL-02"), ("外径12の樹脂外座金数", "4"),
                                 ("L金具 本体 / 浅 / 深", "6 / 8 / 8")]:
                expect(row.locator("td").nth(headings.index(label))).to_have_text(value)
            checks.append(f"{width} current 3U60 brackets by assembly")
        links = nav_hrefs(sidebar(page, width))
        check(f"{width} {slug} active sidebar excludes archive and former design pages",
              "/docs/metal-case/" + slug in links and not any(
                  "/archive/" in link or link.endswith(("/metal-r03", "/r15-no-corner-brackets-01"))
                  for link in links))


def exercise_archive(page, width):
    visit(page, "/docs/archive/")
    expect(page.locator('main a[href^="/docs/archive/metal-case"]').first).to_be_visible()
    for project in ["printed-5mm", "tenbox-v2"]:
        check(f"{width} archive landing has no {project} archive", page.locator(f'main a[href^="/docs/archive/{project}"]').count() == 0)
        response = page.request.get(f"{BASE}/docs/archive/{project}/")
        check(f"{width} retired {project} archive URL is absent", response.status == 404)
    checks.append(f"{width} archive landing links only the metal-case archive")
    visit(page, "/docs/archive/metal-case/design/r10-fullset-01/")
    check(f"{width} archived R10 page shows the archive banner", page.locator("text=アーカイブ（履歴）").count() > 0)
    check(f"{width} archived R10 page points to current 7U40", page.locator('main a[href*="/docs/metal-case/models/7u40"]').count() > 0)
    for current in ["/docs/metal-case/models/7u40/", "/docs/printed-5mm/ventilation/"]:
        visit(page, current)
        pager = page.locator("[data-doc-pager] a[href]").evaluate_all("links => links.map(a => new URL(a.href).pathname)")
        check(f"{width} {current} prev/next stays out of the archive", not any(href.startswith("/docs/archive") for href in pager))
    page.screenshot(path=str(OUT / f"current-r15-{width}.png"), full_page=True)


def exercise_search(page):
    response = page.request.get(BASE + "/search-index.json")
    check("search index GET HTTP 200", response.status == 200)
    index = response.json()
    searched = {item["url"].rstrip("/") for item in index if not str(item.get("id", "")).startswith("asset:")}
    for row in ROUTES["entries"]:
        canonical = route_for(row["canonical"]).rstrip("/")
        if row["canonical"].startswith("archive/") and not ARCHIVE_LANDING.match(row["canonical"]):
            check("search excludes archive detail " + row["canonical"], canonical not in searched)
        else:
            check("search canonical " + row["canonical"], canonical in searched)
        old = ([row["source"]] if row.get("source") and row["source"] != row["canonical"] else []) + [a["path"] for a in row.get("aliases", [])]
        for source in old:
            check("search excludes compatibility " + source, route_for(source).rstrip("/") not in searched)
    page.keyboard.press("Control+k")
    input_box = page.locator("[data-search-input]")
    expect(input_box).to_be_visible()
    input_box.fill("10BOX")
    result = page.locator('[data-search-results] a[href^="/docs/tenbox-v2"]')
    expect(result.first).to_be_visible()
    checks.append("live search returns canonical 10BOX-v2 pages")
    page.screenshot(path=str(OUT / "search-10box.png"), full_page=True)
    page.keyboard.press("Escape")
    expect(input_box).not_to_be_visible()
    checks.append("search Escape closes dialog")


def main():
    with sync_playwright() as playwright:
        options = {"headless": True, "args": ["--no-sandbox", "--enable-unsafe-swiftshader"]}
        executable = os.environ.get("CHROMIUM_EXECUTABLE")
        if executable:
            options["executable_path"] = executable
        browser = playwright.chromium.launch(**options)
        report = {"base": BASE, "browser": browser.version, "checks": checks, "errors": errors, "passed": False}
        page = None
        try:
            for width in [1440, 390]:
                context = browser.new_context(viewport={"width": width, "height": 1000})
                page = context.new_page()
                page.on("pageerror", lambda error: errors.append(str(error)))
                exercise_metal_7u40(page, width)
                exercise_printed(page, width)
                exercise_sections(page, width)
                exercise_origin(page, width)
                exercise_current_metal(page, width)
                exercise_archive(page, width)
                if width == 1440:
                    exercise_search(page)
                    exercise_downloads(page)
                context.close()
            check("no browser JavaScript errors", not errors)
            report["passed"] = True
        except Exception as error:
            report["failure"] = str(error)
            if page and not page.is_closed():
                page.screenshot(path=str(OUT / "failure.png"), full_page=True)
            raise
        finally:
            (OUT / "checks.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
            browser.close()
        print(f"Case navigation: {len(checks)} checks passed; evidence {OUT}")


if __name__ == "__main__":
    main()
