"""Isolated browser acceptance tests; never uses a persistent/profile browser."""
import argparse
import copy
import functools
import http.server
import json
from pathlib import Path
import threading
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def wrapped(data):
    return "window.RENTALS = " + json.dumps(data).replace("<", "\\u003c") + ";\n"


def run(base_url, artifacts):
    raw = (ROOT / "data.js").read_text()
    data = json.loads(raw[len("window.RENTALS = "):].rstrip().removesuffix(";"))
    origin = urlparse(base_url).netloc
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            for name, width, height in [("mobile", 390, 844), ("desktop", 1440, 1000)]:
                context = browser.new_context(viewport={"width": width, "height": height},
                                              is_mobile=name == "mobile", device_scale_factor=1)
                errors = []
                external = []
                page = context.new_page()
                page.on("pageerror", lambda error: errors.append(str(error)))

                def route_request(route):
                    if urlparse(route.request.url).netloc != origin:
                        if urlparse(route.request.url).hostname not in ["cloudinary.roomies.pics", "solo.sg"]:
                            external.append(route.request.url)
                        route.abort()
                    else:
                        route.continue_()

                context.route("**/*", route_request)
                page.goto(base_url, wait_until="networkidle")
                page.locator(".card").first.wait_for()
                assert page.locator("html").get_attribute("lang") == "zh-Hant"
                assert page.locator(".card").first.get_attribute("data-source") == "Roomies"
                assert str(len(data["listings"])) in page.locator("#count").inner_text().replace(",", "")
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), name
                assert page.locator(".card .gallery:not(.no-gallery)").count() > 0
                page.locator(".advanced-filters summary").click()
                page.select_option("#sort", "source")
                assert page.locator(".card").first.get_attribute("data-source") == "PropertyGuru"

                # Traverse every real page, rather than checking only the first cards.
                seen = []
                while True:
                    seen.extend(page.locator(".card").evaluate_all("(cards) => cards.map(c => c.dataset.id)"))
                    for anchor in page.locator(".source-link").all():
                        parsed = urlparse(anchor.get_attribute("href"))
                        assert parsed.scheme == "https"
                        assert parsed.netloc in ["www.propertyguru.com.sg", "www.roomies.sg", "solo.sg"]
                        assert anchor.get_attribute("rel") == "noopener noreferrer"
                    if page.locator("#next").is_disabled():
                        break
                    page.locator("#next").click()
                assert len(seen) == len(data["listings"])
                assert set(seen) == {item["id"] for item in data["listings"]}
                page.locator("#reset").click()
                with_photos = sum(bool(item["photos"]) for item in data["listings"])
                page.select_option("#photos", "with")
                assert f"符合 {with_photos:,}" in page.locator("#count").inner_text()
                page.select_option("#photos", "without")
                assert f"符合 {len(data['listings']) - with_photos:,}" in page.locator("#count").inner_text()
                assert page.locator(".gallery:not(.no-gallery)").count() == 0
                page.locator("#reset").click()

                for group in ["priority", "pending", "unread", "excluded"]:
                    page.locator(f'button[data-group="{group}"]').click()
                    expected = sum(item["group"] == group for item in data["listings"])
                    assert f"符合 {expected:,}" in page.locator("#count").inner_text()
                    assert all(value == group for value in page.locator(".card").evaluate_all(
                        "(cards) => cards.map(c => c.dataset.group)"))
                page.locator("#reset").click()
                page.select_option("#source", "SOLO")
                assert all(value == "SOLO" for value in page.locator(".card").evaluate_all(
                    "(cards) => cards.map(c => c.dataset.source)"))
                page.select_option("#room", "master")
                page.fill("#maxRent", "2000")
                expected = sum(item["source"] == "SOLO" and item["roomType"] == "master"
                               and (item["rentSGD"] is None or item["rentSGD"] <= 2000)
                               for item in data["listings"])
                assert f"符合 {expected:,}" in page.locator("#count").inner_text()
                page.locator("#reset").click()
                page.select_option("#sort", "rent")
                rents = page.locator(".card").evaluate_all(
                    "(cards) => cards.map(c => Number(c.querySelector('.rent').firstChild.textContent.replace(/[^0-9.]/g, '')))")
                assert rents == sorted(rents)
                page.fill("#query", '<img src=x onerror="window.XSS=1">')
                assert page.locator(".empty").count() == 1
                assert not page.locator("#pagination").is_visible()
                assert page.evaluate("window.XSS === undefined")
                assert page.locator("img").count() == 0
                page.locator("#reset").click()
                page.locator("#refresh").click()
                page.wait_for_function("() => document.querySelector('#notice').textContent.startsWith('已載入')")
                assert page.locator(".card").first.get_attribute("data-source") == "Roomies"
                page.locator(".coverage-panel summary").click()
                assert page.locator("#coverage article").count() == 3
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), name
                if name == "mobile":
                    page.set_viewport_size({"width": 320, "height": 700})
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "320px"
                    page.set_viewport_size({"width": width, "height": height})
                if artifacts:
                    artifacts.mkdir(parents=True, exist_ok=True)
                    page.evaluate("window.scrollTo(0, 0)")
                    page.screenshot(path=str(artifacts / f"dashboard-{name}.png"))
                    page.locator(".card").first.screenshot(path=str(artifacts / f"card-{name}.png"))
                assert not errors, errors
                assert not external, external
                print(f"PASS {name}: full-pool pagination, groups, source/room/rent/photos, sorting, empty/XSS, links, refresh, responsive; no unapproved external requests")
                context.close()

            # Unknown states and fail-closed data use synthetic copies of public data only.
            context = browser.new_context(viewport={"width": 390, "height": 844})
            page = context.new_page()
            synthetic = copy.deepcopy(data)
            for item in synthetic["listings"]:
                item["rentSGD"] = None
                item["knownMonthlyMinimumSGD"] = None
                item["allInMonthlySGD"] = None
            context.route("**/data.js", lambda route: route.fulfill(
                status=200, content_type="application/javascript", body=wrapped(synthetic)))
            page.goto(base_url, wait_until="networkidle")
            page.locator(".card").first.wait_for()
            page.locator(".advanced-filters summary").click()
            page.fill("#maxRent", "1")
            assert page.locator(".card").count() > 0
            assert "租金未知" in page.locator(".card").first.inner_text()
            page.locator(".card").first.locator(".card-details summary").click()
            assert "全包月費未知" in page.locator(".card").first.inner_text()
            page.uncheck("#includeUnknown")
            assert page.locator(".empty").count() == 1
            context.close()
            context = browser.new_context()
            page = context.new_page()
            synthetic["listings"][0]["area"] = '<img src=x onerror="window.XSS=1">'
            context.route("**/data.js", lambda route: route.fulfill(
                status=200, content_type="application/javascript", body=wrapped(synthetic)))
            page.goto(base_url, wait_until="networkidle")
            assert "白名單驗證失敗" in page.locator("#notice").inner_text()
            assert page.locator(".card").count() == 0
            assert page.evaluate("window.XSS === undefined")
            context.close()
            print("PASS synthetic: unknown prices retained/excluded explicitly; XSS data rejected")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url")
    parser.add_argument("--artifacts", type=Path)
    args = parser.parse_args()
    if args.base_url:
        run(args.base_url, args.artifacts)
    else:
        server = http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(ROOT)))
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            run(f"http://127.0.0.1:{server.server_port}/", args.artifacts)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
