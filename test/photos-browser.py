"""Actual source-image decoding and gallery acceptance in an isolated browser."""
import argparse
import asyncio
import functools
import http.server
import json
from pathlib import Path
import threading
from datetime import datetime, timezone

from playwright.async_api import async_playwright


ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


async def run(base_url, artifacts, interactions_only=False):
    raw = (ROOT / "data.js").read_text()
    data = json.loads(raw[len("window.RENTALS = "):].rstrip().removesuffix(";"))
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(channel="chrome", headless=True)
        try:
            for name, width, height in [("mobile", 390, 844), ("desktop", 1440, 1000)]:
                context = await browser.new_context(viewport={"width": width, "height": height},
                                                    is_mobile=name == "mobile")
                page = await context.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                await page.goto(base_url, wait_until="domcontentloaded")
                image = page.locator(".card .listing-photo").first
                await image.wait_for()
                await page.wait_for_function(
                    "() => {const i=document.querySelector('.card .listing-photo');return i?.complete && i.naturalWidth>0}")
                card = page.locator(".card").first
                gallery = card.locator(".gallery")
                assert await gallery.get_attribute("data-loaded") == "true"
                assert await image.evaluate("(i) => getComputedStyle(i).objectFit") == "contain"
                assert await image.get_attribute("width") == "1280"
                assert await image.get_attribute("loading") == "eager"
                first_id = await card.get_attribute("data-id")
                item = next(item for item in data["listings"] if item["id"] == first_id)
                assert len(item["photos"]) > 1
                assert await card.locator(".thumbnail").count() == len(item["photos"])
                assert not await card.locator(".card-details").evaluate("(d) => d.open")
                await card.locator(".photo-next").click()
                assert await gallery.get_attribute("data-index") == "1"
                await page.wait_for_function(
                    "() => document.querySelector('.card .gallery').dataset.loaded === 'true'")
                await card.locator(".thumbnail").first.click()
                assert await gallery.get_attribute("data-index") == "0"
                if name == "mobile":
                    stage = card.locator(".photo-stage")
                    await stage.dispatch_event("pointerdown", {"clientX": 300, "clientY": 200, "pointerType": "touch"})
                    await stage.dispatch_event("pointerup", {"clientX": 80, "clientY": 202, "pointerType": "touch"})
                    assert await gallery.get_attribute("data-index") == "1"
                await card.locator(".photo-open").click()
                dialog = page.locator("#lightbox")
                await dialog.wait_for(state="visible")
                assert await dialog.locator(".thumbnail").count() == len(item["photos"])
                await page.keyboard.press("End")
                assert await dialog.locator(".gallery").get_attribute("data-index") == str(len(item["photos"]) - 1)
                await page.keyboard.press("Home")
                assert await dialog.locator(".gallery").get_attribute("data-index") == "0"
                await page.keyboard.press("ArrowRight")
                assert await dialog.locator(".gallery").get_attribute("data-index") == "1"
                await page.keyboard.press("Escape")
                assert not await dialog.is_visible()
                assert await card.locator(".photo-open").evaluate("(b) => document.activeElement === b")
                await card.locator(".photo-open").click()
                await page.locator("#lightbox-close").click()
                assert not await dialog.is_visible()
                assert await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                if artifacts:
                    artifacts.mkdir(parents=True, exist_ok=True)
                    await page.evaluate("window.scrollTo(0,0)")
                    await page.screenshot(path=str(artifacts / f"photo-first-{name}.png"))
                    await card.screenshot(path=str(artifacts / f"photo-card-{name}.png"))
                assert not errors, errors
                print(f"PASS actual {name}: decoded first/next image, contain-fit, full thumbnails, swipe/arrows, lightbox keyboard/Esc/button close and focus restore", flush=True)
                await page.locator(".advanced-filters summary").click()
                await page.select_option("#source", "SOLO")
                await page.wait_for_function(
                    "() => {const i=document.querySelector('.card .listing-photo');return i?.complete && i.naturalWidth>0}")
                assert await page.locator(".card").first.get_attribute("data-source") == "SOLO"
                print(f"PASS actual {name}: SOLO image decoded on dashboard origin", flush=True)
                await context.close()

            context = await browser.new_context(viewport={"width": 390, "height": 844})
            page = await context.new_page()
            await context.route("https://cloudinary.roomies.pics/**", lambda route: route.abort())
            await page.goto(base_url, wait_until="domcontentloaded")
            await page.wait_for_function(
                "() => document.querySelector('.photo-fallback')?.textContent.includes('無法載入')")
            assert "無法載入" in await page.locator(".photo-fallback").first.inner_text()
            assert await page.locator(".card .source-link").first.is_visible()
            await page.locator(".photo-next").first.click()
            await page.wait_for_function(
                "() => document.querySelector('.photo-fallback')?.textContent.includes('無法載入')")
            assert await page.locator(".card .gallery").first.get_attribute("data-loaded") == "false"
            await page.locator(".advanced-filters summary").click()
            await page.select_option("#source", "PropertyGuru")
            assert "另行授權" in await page.locator(".no-gallery").first.inner_text()
            assert await page.locator(".card img").count() == 0
            await context.close()
            print("PASS failed images: visible truthful fallback, controls remain usable, original source link; PG permission fallback", flush=True)
            if interactions_only:
                return

            # Test every gallery-bearing record, not a sample. Try another picture
            # only if its earlier pictures failed; the requested metric is records
            # with at least one usable image, not all CDN variants ever stored.
            context = await browser.new_context()
            page = await context.new_page()
            await page.goto(base_url, wait_until="domcontentloaded")
            outcomes = {}
            galleries = [item["photos"] for item in data["listings"] if item["photos"]]
            for position in range(max(map(len, galleries), default=0)):
                images = list(dict.fromkeys(photos[position] for photos in galleries
                    if position < len(photos) and not any(outcomes.get(url, {}).get("loaded") for url in photos)
                    and photos[position] not in outcomes))
                for offset in range(0, len(images), 8):
                    batch = images[offset:offset + 8]
                    result = await page.evaluate("""async (urls) => Promise.all(urls.map(url => new Promise(resolve => {
                    const image = new Image();
                    const finish = loaded => { clearTimeout(timer); image.onload = null; image.onerror = null;
                        if (!loaded) image.src = ''; resolve({url,loaded,width:image.naturalWidth,height:image.naturalHeight}); };
                    const timer = setTimeout(() => finish(false), 20000);
                    image.referrerPolicy = 'no-referrer';
                    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
                    image.onerror = () => finish(false);
                    image.src = url;
                })))""", batch)
                    outcomes.update({row["url"]: row for row in result})
                    if offset % 80 == 0:
                        print(f"Image round {position + 1}: tested {min(offset + 8, len(images))}/{len(images)} pending URLs", flush=True)
            report = {"generatedAt": data["generatedAt"], "testedAt": datetime.now(timezone.utc).isoformat(),
                      "url": base_url, "sources": {}}
            for source in ["PropertyGuru", "Roomies", "SOLO"]:
                items = [item for item in data["listings"] if item["source"] == source]
                report["sources"][source] = {
                    "records": len(items),
                    "withExportedGallery": sum(bool(item["photos"]) for item in items),
                    "withDecodedImage": sum(any(outcomes.get(url, {}).get("loaded") for url in item["photos"]) for item in items),
                    "galleryButNoDecodedImage": sum(bool(item["photos"]) and not any(
                        outcomes.get(url, {}).get("loaded") for url in item["photos"]) for item in items),
                    "withoutGallery": sum(not item["photos"] for item in items)
                }
            report["uniqueImagesTested"] = len(outcomes)
            report["uniqueImagesDecoded"] = sum(row["loaded"] for row in outcomes.values())
            report["uniqueImagesFailed"] = sum(not row["loaded"] for row in outcomes.values())
            print("ACTUAL IMAGE COVERAGE", json.dumps(report, ensure_ascii=False))
            if artifacts:
                (artifacts / "image-load-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
                (artifacts / "image-failures.json").write_text(json.dumps(
                    [row for row in outcomes.values() if not row["loaded"]], indent=2))
            assert report["sources"]["Roomies"]["withDecodedImage"] > 0
            assert report["sources"]["SOLO"]["withDecodedImage"] > 0
            await context.close()
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url")
    parser.add_argument("--artifacts", type=Path)
    parser.add_argument("--interactions-only", action="store_true")
    args = parser.parse_args()
    if args.base_url:
        asyncio.run(run(args.base_url, args.artifacts, args.interactions_only))
    else:
        server = http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(ROOT)))
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            asyncio.run(run(f"http://127.0.0.1:{server.server_port}/", args.artifacts, args.interactions_only))
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
