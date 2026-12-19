#!/usr/bin/env python3
"""Run with Playwright and CHROMIUM set to a Chrome/Chromium executable.
Adds a test-only control to exercise the existing menu hookup; no source HTML
is modified. An unmodified page is checked first for the unchanged menu.
"""
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from playwright.sync_api import TimeoutError as BrowserTimeout, expect

ROOT = Path(__file__).resolve().parents[1]
PAGE = "/ohmspire/circuit-studio/"
SAMPLE = ROOT / "tests/fixtures/series-rl.ltspice.asc"
MARKER = '<button type="button" data-export="asc">LTspice test only</button>'


class Server(SimpleHTTPRequestHandler):
    def end_headers(self):
        for key, value in HEADERS.get(self.path, []):
            self.send_header(key, value)
        return super().end_headers()


HEADERS = {}
for line in (ROOT / "public/_headers").read_text().splitlines():
    if not line or line.startswith("#"):
        continue
    if line[0].isspace():
        key, value = line.strip().split(": ", 1)
        HEADERS[route].append((key, value))
    else:
        route = line
        HEADERS[route] = []


def no_download(page, action):
    try:
        with page.expect_download(timeout=900):
            action()
    except BrowserTimeout:
        return
    raise AssertionError("unexpected download")


def run():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Server, directory=ROOT / "public")) as http:
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        url = f"http://127.0.0.1:{http.server_port}{PAGE}"
        with sync_playwright() as play:
            browser = play.chromium.launch(executable_path=os.environ["CHROMIUM"])
            print("Chromium", browser.version)
            page = browser.new_page(accept_downloads=True, viewport={"width": 1440, "height": 960})
            page.goto(url)
            page.wait_for_selector('.workspace[data-integrity="valid"]')
            assert page.locator('[data-export="asc"]').count() == 0
            assert page.locator("#fixture-export [data-export]").count() == 3
            print("PASS approved page has the same three export controls")

            def inject(route):
                result = route.fetch()
                html = result.text().replace('<p>Simulation Export</p>', MARKER + '<p>Simulation Export</p>')
                assert html.count(MARKER) == 1
                route.fulfill(response=result, body=html)

            page.route(url, inject)
            page.reload()
            page.wait_for_selector('.workspace[data-integrity="valid"]')
            item = page.locator('[data-export="asc"]')
            assert item.get_attribute("hidden") is not None
            no_download(page, lambda: item.evaluate("(e) => e.click()"))
            print("PASS schematic-only circuit refuses ASC even if clicked programmatically")

            page.get_by_role("button", name="Series RL circuit", exact=True).click()
            page.wait_for_selector('.workspace[data-example="generated"][data-integrity="valid"]')
            page.locator("#fixture-export summary").click()
            with page.expect_download() as event:
                item.click()
            download = event.value
            data = download.path().read_bytes()
            assert download.suggested_filename.endswith(".asc")
            assert data == SAMPLE.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            output = os.environ.get("ASC_DOWNLOAD")
            if output:
                Path(output).write_bytes(data)
            print(f"PASS actual Blob download ({download.suggested_filename}, {len(data)} bytes)")
            page.locator("#series-run").click()
            expect(page.locator("#series-results")).to_contain_text("1011 samples", timeout=15000)
            result = page.locator("#series-results").text_content()
            assert "100.0 µs: 153.808 mA · 1011 samples" in result
            print("PASS unchanged browser ngspice 47 Series RL:", result)

            no_download(page, lambda: item.evaluate("""e => {
              e.click();
              const source = document.getElementById('graph-request');
              source.value = '{}';
              source.dispatchEvent(new Event('input',{bubbles:true}));
            }"""))
            assert page.locator(".workspace").get_attribute("data-integrity") == "invalid"
            no_download(page, lambda: item.evaluate("(e) => e.click()"))
            print("PASS edit cancels in-flight export; invalid revision refuses export")
            # Existing restore control may be in an internally hidden tools
            # group on this approved layout; use its actual event handler.
            page.locator("#fixture-restore").evaluate("(e) => e.click()")
            page.wait_for_selector('.workspace[data-integrity="valid"]')
            page.locator("#fixture-export summary").click()
            with page.expect_download() as event:
                item.click()
            assert event.value.path().read_bytes() == data
            print("PASS gate revalidates restore before exporting the same bytes")
            browser.close()
        http.shutdown()


if __name__ == "__main__":
    run()
