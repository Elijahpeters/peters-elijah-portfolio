"""Actual Chromium regression for the exact local Studio checkout.

Install Playwright and Pillow. Run from the portfolio root:
  CHROMIUM=/path/to/chromium python scripts/check-ohmspire-studio.py

Set EVIDENCE_DIR to keep downloaded files. The local HTTP server copies the
repo's scoped Ohmspire headers; it does not deploy or contact production.
"""
from contextlib import contextmanager
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
from threading import Thread
from xml.etree import ElementTree as ET

from PIL import Image
from playwright.sync_api import expect, sync_playwright

DECK = "07fbe8f7c7fe2113999eaf1a99d270c91ef32518adc695df245dc57fbcfaec00"
ENGINE = "82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018"
EVIDENCE = os.environ.get("EVIDENCE_DIR")
PUBLIC = Path(os.environ.get("PUBLIC_DIR", "public"))


@contextmanager
def local_site():
    headers = {}
    for line in (PUBLIC / "_headers").read_text().splitlines():
        if line.startswith("/"):
            headers[line] = []
            path = line
        elif line.startswith("  "):
            headers[path].append(line.strip().split(": ", 1))

    class Assets(SimpleHTTPRequestHandler):
        def guess_type(self, path):
            return "application/wasm" if path.endswith(".wasm") else super().guess_type(path)

        def end_headers(self):
            for key, value in headers.get(self.path.split("?", 1)[0], []):
                if key.lower() != "content-type":
                    self.send_header(key, value)
            super().end_headers()

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Assets, directory=str(PUBLIC))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/ohmspire/circuit-studio/"
        finally:
            server.shutdown()
            thread.join()


def ask(page, query):
    page.locator("#studio-ask").fill(query)
    page.locator("#studio-ask-go").click()
    expect(page.locator("#studio-ask-go")).to_be_enabled()
    expect(page.locator("#panel")).to_have_attribute("data-stage", "shown")


def download(page, fmt, case=None):
    page.locator("#fixture-export summary").click()
    with page.expect_download() as event:
        page.locator(f'#fixture-export [data-export="{fmt}"]').click()
    assert event.value.suggested_filename.endswith("." + fmt)
    data = event.value.path().read_bytes()
    if case:
        print(f"{case}.{fmt}: bytes={len(data)} sha256={sha256(data).hexdigest()}", flush=True)
        if EVIDENCE:
            directory = Path(EVIDENCE)
            directory.mkdir(parents=True, exist_ok=True)
            (directory / f"{case}.{fmt}").write_bytes(data)
    return data


def clicked_run(page):
    for _ in range(40):
        page.locator("#series-run").click()
        if page.locator("#sim-state").inner_text() != "Loading":
            return
        page.wait_for_timeout(250)
    raise AssertionError("worker remained unavailable")


def assert_cleared(page):
    expect(page.locator("#simcard")).to_be_hidden()
    expect(page.locator("#sim-line")).to_have_attribute("points", "")
    assert page.locator("#sim-n").inner_text() == "0"
    for name in ("deck-sha256", "engine-sha256", "engine-version", "profile-id"):
        assert page.locator("#series-status").get_attribute("data-" + name) is None


def open_studio(browser, url, reduced="reduce", setup=None, width=1440):
    page = browser.new_page(accept_downloads=True, reduced_motion=reduced,
                            viewport={"width": width, "height": 1000})
    if setup:
        setup(page)
    response = page.goto(url)
    assert response.ok
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "worker-src 'self'" in response.headers["content-security-policy"]
    return page


with local_site() as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"))
    print("Chromium", browser.version, flush=True)
    page = open_studio(browser, url)
    if os.environ.get("BASELINE_WAVEFORM_ONLY") == "1":
        ask(page, "Simulate a series RL circuit")
        page.evaluate("""() => document.addEventListener('simulation:completed',
            e => { window.actual = e.detail; }, { once: true })""")
        clicked_run(page)
        expect(page.locator("#sim-state")).to_have_text("Complete", timeout=15000)
        prior = page.evaluate("window.actual")
        assert (prior["version"], prior["deckHash"], prior["engineHash"]) == ("ngspice-47", DECK, ENGINE)
        assert len(prior["points"]) == 1011
        target = Path(EVIDENCE)
        target.mkdir(parents=True, exist_ok=True)
        (target / "baseline-waveform.json").write_text(json.dumps(prior["points"], separators=(",", ":")) + "\n")
        print("Baseline Series RL:", prior["version"], len(prior["points"]), prior["points"][-1], flush=True)
        browser.close()
        raise SystemExit(0)
    ask(page, "Simulate a series RL circuit")
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "valid")
    revision = page.locator(".workspace").get_attribute("data-revision")
    expected = page.evaluate("""() => compilePrivateSchematic(
        JSON.stringify(studioSeriesRL), new AbortController().signal)""")
    before = json.loads(download(page, "json", "before"))
    assert before == {**expected["project"], "simulation_status": "not_run"}
    svg = download(page, "svg", "series-rl")
    assert svg == expected["svg"].encode()
    root = ET.fromstring(svg)
    assert root.tag == "{http://www.w3.org/2000/svg}svg"
    assert all(name in svg.decode() for name in ("VRAIL", "LSTORE", "RDAMP"))
    png = download(page, "png", "series-rl")
    img = Image.open(BytesIO(png))
    _, _, w, h = map(int, root.attrib["viewBox"].split())
    assert img.format == "PNG" and img.size == (1200, int(1200 * h / w + 0.5))
    img.verify()
    pixels = Image.open(BytesIO(png)).convert("RGBA")
    assert all(lo != hi for lo, hi in pixels.getextrema()[:3]), "empty schematic PNG"
    assert pixels.getpixel((0, 0)) == (246, 249, 255, 255)

    page.evaluate("""() => document.addEventListener('simulation:completed',
       e => { window.actual = e.detail; }, { once: true })""")
    clicked_run(page)
    expect(page.locator("#sim-state")).to_have_text("Complete", timeout=15000)
    for selector, value in [("#sim-n", "1011"), ("#sim-t", "100.0"), ("#sim-i", "153.808")]:
        expect(page.locator(selector)).to_have_text(value)
    out = page.evaluate("window.actual")
    assert (out["version"], len(out["points"]), out["revision"]) == ("ngspice-47", 1011, revision)
    assert (out["profileId"], out["deckHash"], out["engineHash"]) == ("series-rl-transient-v1", DECK, ENGINE)
    assert out["runId"] == 1
    if EVIDENCE:
        (Path(EVIDENCE) / "candidate-waveform.json").write_text(
            json.dumps(out["points"], separators=(",", ":")) + "\n")
    expect(page.locator("#series-results")).to_have_attribute("data-run-id", "1")
    expect(page.locator("#series-status")).to_have_attribute("data-deck-sha256", DECK)
    assert json.loads(download(page, "json", "completed")) == {**before, "simulation_status": "completed"}
    assert download(page, "svg") == svg
    assert Image.open(BytesIO(download(page, "png"))).convert("RGBA").tobytes() == pixels.tobytes()
    print("Series RL:", out["version"], len(out["points"]), out["points"][-1],
          "revision", revision, "profile", out["profileId"], "deck", DECK, "binary", ENGINE, flush=True)

    # Exercise the existing nonvisual edit/restore paths without changing layout.
    page.locator("#graph-request").evaluate("""el => {
      const raw = JSON.parse(el.value);
      raw.graph.components.find(c => c.type === 'resistor').value = "47 Ω";
      el.value = JSON.stringify(raw);
      el.dispatchEvent(new Event('input', {bubbles:true}));
    }""")
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "invalid")
    expect(page.locator("#fixture-export")).to_be_hidden()
    assert_cleared(page)
    page.locator("#fixture-restore").evaluate("el => el.click()")
    expect(page.locator(".workspace")).to_have_attribute("data-revision", revision)
    assert json.loads(download(page, "json", "restored")) == before
    page.locator("#series-results").evaluate("""el => el.dispatchEvent(
        new CustomEvent('simulation:completed', {bubbles:true,detail:window.actual}))""")
    assert_cleared(page)
    print("Edit and same-revision restore clear outputs; delayed completion ignored: PASS", flush=True)

    for query in ("buck converter", "bridge rectifier", "common-emitter amplifier",
                  "Schmitt oscillator", "low-side motor driver", "AND gate"):
        ask(page, query)
        assert_cleared(page)
        assert json.loads(download(page, "json"))["simulation_status"] == "not_supported"
        page.locator("#series-run").click()
        expect(page.locator("#sim-state")).to_have_text("Not available")
        assert page.locator("#sim-line").get_attribute("points") == ""
    print("Six existing schematic-only examples: PASS", flush=True)
    page.close()

    replay = open_studio(browser, url, reduced="no-preference")
    ask(replay, "series RL circuit")
    clicked_run(replay)
    expect(replay.locator("#simcard")).to_have_attribute("data-state", "replay")
    replay.locator("#graph-request").evaluate("el => el.dispatchEvent(new Event('input', {bubbles:true}))")
    replay.wait_for_timeout(2600)  # let any wrongly queued 2.4 s replay finish
    assert_cleared(replay)
    replay.close()
    print("Editing during active waveform replay cancels queued animation frames: PASS", flush=True)

    blocked = open_studio(browser, url, setup=lambda p: p.route("**/ngspice.wasm", lambda r: r.abort()))
    ask(blocked, "series RL circuit")
    expect(blocked.locator("#series-status")).to_contain_text("could not start")
    blocked.locator("#series-run").click()
    expect(blocked.locator("#sim-state")).to_have_text("Failed")
    expect(blocked.locator("#sim-msg")).to_contain_text("could not start")
    assert json.loads(download(blocked, "json", "startup-failed"))["simulation_status"] == "not_run"
    assert blocked.locator("#sim-line").get_attribute("points") == ""
    print("Unavailable solver: accurate visible error, no run and no waveform: PASS", flush=True)
    blocked.close()

    def wrong_deck(route):
        response = route.fetch()
        source = response.text()
        boundary = "profileId:profile.id,deckHash,engineHash:"
        assert source.count(boundary) == 1
        route.fulfill(response=response, body=source.replace(
            boundary, 'profileId:profile.id,deckHash:"' + "0" * 64 + '",engineHash:'))

    mismatch = open_studio(browser, url, setup=lambda p: p.route("**/series-worker.js", wrong_deck))
    ask(mismatch, "series RL circuit")
    clicked_run(mismatch)
    expect(mismatch.locator("#sim-state")).to_have_text("Failed")
    expect(mismatch.locator("#sim-msg")).to_contain_text("could not be verified")
    assert json.loads(download(mismatch, "json", "wrong-deck"))["simulation_status"] == "failed"
    assert mismatch.locator("#sim-line").get_attribute("points") == ""
    mismatch.close()
    print("Mismatched deck identity: visible run failure, failed JSON, no waveform: PASS", flush=True)

    phone = open_studio(browser, url, width=390)
    expect(phone.locator(".phone-note")).to_be_visible()
    expect(phone.locator(".studio-app")).to_be_hidden()
    print("390 CSS px Chromium emulation: approved larger-screen message; no simulation UI", flush=True)
    browser.close()
