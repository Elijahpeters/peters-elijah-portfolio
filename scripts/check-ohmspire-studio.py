"""Actual Chromium regression for the exact local Studio checkout.

Install Playwright and Pillow. Run from the portfolio root:
  CHROMIUM=/path/to/chromium python scripts/check-ohmspire-studio.py

Set EVIDENCE_DIR to keep downloaded files. The local HTTP server copies the
repo's scoped Ohmspire headers; it does not deploy or contact production.
The engine regression HTML is injected by the local test server only. Use
check-ohmspire-chat.py for the unmodified visitor entry-point tests.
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
BASELINE = os.environ.get("BASELINE_WAVEFORM_ONLY") == "1"
ENGINE_FIXTURE = Path("scripts/fixtures/ohmspire-studio-engine.inc.html")


def test_engine_html():
    html = (PUBLIC / "ohmspire/circuit-studio/index.html").read_text()
    scripts, controls = ENGINE_FIXTURE.read_text().split("<!-- WORKSPACE -->")
    return html.replace("</head>", scripts + "</head>").replace(
        '</section>\n<h1 class="studio-title">', controls + '</section>\n<h1 class="studio-title">'
    ).encode()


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
        def do_GET(self):
            # Only the harness route gets the old direct engine controls.
            if self.path == "/ohmspire/circuit-studio/" and not BASELINE:
                body = test_engine_html()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                super().do_GET()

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


def select_circuit(page, key):
    if BASELINE:
        page.locator("#studio-ask").fill("Simulate a series RL circuit")
        page.locator("#studio-ask-go").click()
        expect(page.locator("#studio-ask-go")).to_be_enabled()
        expect(page.locator("#panel")).to_have_attribute("data-stage", "shown")
        return
    page.evaluate("""key => {
      if (key === 'series-rl') document.getElementById('series-load').click();
      else {
        const picker = document.getElementById('fixture');
        picker.value = key;
        picker.dispatchEvent(new Event('change'));
      }
    }""", key)
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "valid")
    page.evaluate("""() => {
      document.getElementById('panel').dataset.stage = 'shown';
      document.querySelector('.workspace').dataset.stage = 'shown';
    }""")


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


def read_project(page, state, case=None, *, startup_error=None):
    project = json.loads(download(page, "json", case))
    assert project["simulation_status"] == state, project
    assert ("simulation_provenance" in project) == (state == "completed"), project
    if startup_error is None:
        assert "simulation_startup_error" not in project, project
    else:
        assert state == "not_run" and project["simulation_startup_error"] == startup_error, project
    return project


def edit_resistor_and_restore(page, revision):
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
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "valid")


def delay_real_worker(page):
    # Keep the first real Worker alive after Studio requests termination, then
    # release its actual ngspice result from inside that worker. No DOM event
    # or captured result is replayed by the page.
    page.add_init_script("""(() => {
      const Native = globalThis.Worker;
      window.race = {cancelled: false, held: null, delivered: null};
      globalThis.Worker = class extends Native {
        constructor(url, options) {
          super(url, options);
          if (!String(url).endsWith('/series-worker.js') || race.old) return;
          race.old = this;
          this.addEventListener('message', ({data}) => {
            if (data.testHeld) race.held = data;
            if (data.points) race.delivered = {
              id:data.runId, revision:data.revision, count:data.points.length
            };
          });
          this.terminate = () => { race.cancelled = true; };
          race.cleanup = () => Native.prototype.terminate.call(this);
        }
      };
    })()""")

    def intercept(route):
        response = route.fetch()
        source = response.text()
        prelude = """'use strict';
        const sendActual = self.postMessage.bind(self);
        let heldResult = null;
        self.addEventListener('message', event => {
          if (event.data?.testRelease !== true) return;
          event.stopImmediatePropagation();
          if (!heldResult) throw Error('Expected a real worker result');
          sendActual(heldResult);
          heldResult = null;
        });
        self.postMessage = message => {
          if (!message.points || message.runId !== 1) return sendActual(message);
          heldResult = message;
          sendActual({testHeld:true, id:message.runId, revision:message.revision});
        };
        """
        route.fulfill(response=response, body=prelude + source)

    page.route("**/series-worker.js", intercept)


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
        select_circuit(page, "series-rl")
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
    select_circuit(page, "series-rl")
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "valid")
    revision = page.locator(".workspace").get_attribute("data-revision")
    expected = page.evaluate("""() => compilePrivateSchematic(
        JSON.stringify(studioSeriesRL), new AbortController().signal)""")
    before = read_project(page, "not_run", "before")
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
    proof = {
        "circuit_revision": revision, "run_id": 1, "deck_sha256": DECK,
        "profile_id": "series-rl-transient-v1", "engine_sha256": ENGINE,
        "engine_version": "ngspice-47", "sample_count": 1011,
    }
    assert read_project(page, "completed", "completed") == {
        **before, "simulation_status": "completed", "simulation_provenance": proof,
    }
    assert download(page, "svg") == svg
    assert Image.open(BytesIO(download(page, "png"))).convert("RGBA").tobytes() == pixels.tobytes()
    print("Series RL:", out["version"], len(out["points"]), out["points"][-1],
          "revision", revision, "profile", out["profileId"], "deck", DECK, "binary", ENGINE, flush=True)

    edit_resistor_and_restore(page, revision)
    assert read_project(page, "not_run", "restored") == before
    assert_cleared(page)
    print("Editing and restoring the same revision clears UI and JSON evidence: PASS", flush=True)

    for key in ("buck", "bridge", "amplifier", "oscillator", "motor", "logic"):
        select_circuit(page, key)
        assert_cleared(page)
        read_project(page, "not_supported")
        page.locator("#series-run").click()
        expect(page.locator("#sim-state")).to_have_text("Not available")
        assert page.locator("#sim-line").get_attribute("points") == ""
    print("Six existing schematic-only examples: PASS", flush=True)
    page.close()

    race_page = open_studio(browser, url, setup=delay_real_worker)
    select_circuit(race_page, "series-rl")
    assert race_page.locator(".workspace").get_attribute("data-revision") == revision
    clicked_run(race_page)
    race_page.wait_for_function("() => window.race.held !== null")
    assert race_page.evaluate("({id:race.held.id, revision:race.held.revision})") == {
        "id": 1, "revision": revision,
    }
    assert race_page.evaluate("race.delivered") is None
    assert read_project(race_page, "running", "worker-held")
    edit_resistor_and_restore(race_page, revision)
    assert race_page.evaluate("race.cancelled") is True
    assert read_project(race_page, "not_run", "before-delayed-worker")
    race_page.evaluate("race.old.postMessage({testRelease:true})")
    race_page.wait_for_function("() => window.race.delivered !== null")
    delivered = race_page.evaluate("race.delivered")
    assert delivered == {"id": 1, "revision": revision, "count": 1011}
    assert_cleared(race_page)
    assert read_project(race_page, "not_run", "after-delayed-worker")
    race_page.evaluate("race.cleanup()")
    clicked_run(race_page)
    expect(race_page.locator("#sim-state")).to_have_text("Complete", timeout=15000)
    assert read_project(race_page, "completed", "after-fresh-run")["simulation_provenance"] == {
        **proof, "run_id": 2,
    }
    print("Genuine delayed Worker message discarded after same-revision restore:", delivered,
          "; only fresh run 2 exported evidence: PASS", flush=True)
    race_page.close()

    replay = open_studio(browser, url, reduced="no-preference")
    select_circuit(replay, "series-rl")
    clicked_run(replay)
    expect(replay.locator("#simcard")).to_have_attribute("data-state", "replay")
    replay.locator("#graph-request").evaluate("el => el.dispatchEvent(new Event('input', {bubbles:true}))")
    replay.wait_for_timeout(2600)  # let any wrongly queued 2.4 s replay finish
    assert_cleared(replay)
    replay.close()
    print("Editing during active waveform replay cancels queued animation frames: PASS", flush=True)

    blocked = open_studio(browser, url, setup=lambda p: p.route("**/ngspice.wasm", lambda r: r.abort()))
    select_circuit(blocked, "series-rl")
    expect(blocked.locator("#series-status")).to_contain_text("could not start")
    blocked_before = read_project(blocked, "not_run", "startup-no-attempt")
    blocked.locator("#series-run").click()
    expect(blocked.locator("#sim-state")).to_have_text("Failed")
    expect(blocked.locator("#sim-msg")).to_contain_text("could not start")
    expect(blocked.locator("#workbar .pill")).to_have_text("SOLVER UNAVAILABLE")
    assert read_project(blocked, "not_run", "startup-failed", startup_error="solver_unavailable") == {
        **blocked_before, "simulation_startup_error": "solver_unavailable",
    }
    assert blocked.locator("#sim-line").get_attribute("points") == ""
    assert blocked.locator("#sim-n").inner_text() == "0"
    blocked_revision = blocked.locator(".workspace").get_attribute("data-revision")
    edit_resistor_and_restore(blocked, blocked_revision)
    assert read_project(blocked, "not_run", "restored-after-startup-failure") == blocked_before
    select_circuit(blocked, "bridge")
    assert_cleared(blocked)
    read_project(blocked, "not_supported", "unsupported-after-startup-failure")
    print("Unavailable solver: visible error; not_run plus startup code only after attempt; no result leakage: PASS",
          flush=True)
    blocked.close()

    def wrong_deck(route):
        response = route.fetch()
        source = response.text()
        boundary = "profileId:profile.id,deckHash,engineHash:"
        assert source.count(boundary) == 1
        route.fulfill(response=response, body=source.replace(
            boundary, 'profileId:profile.id,deckHash:"' + "0" * 64 + '",engineHash:'))

    mismatch = open_studio(browser, url, setup=lambda p: p.route("**/series-worker.js", wrong_deck))
    select_circuit(mismatch, "series-rl")
    clicked_run(mismatch)
    expect(mismatch.locator("#sim-state")).to_have_text("Failed")
    expect(mismatch.locator("#sim-msg")).to_contain_text("could not be verified")
    read_project(mismatch, "failed", "wrong-deck")
    assert mismatch.locator("#sim-line").get_attribute("points") == ""
    mismatch.close()
    print("Mismatched deck identity: visible run failure, failed JSON, no waveform: PASS", flush=True)

    phone = open_studio(browser, url, width=390)
    expect(phone.locator(".phone-note")).to_be_visible()
    expect(phone.locator(".studio-app")).to_be_hidden()
    print("390 CSS px Chromium emulation: approved larger-screen message; no simulation UI", flush=True)
    browser.close()
