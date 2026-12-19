"""Run against the unchanged Studio layout using Playwright and system Chromium.

Start the test server with:
  python -m http.server 8765 --bind 127.0.0.1 --directory public
Run: python scripts/check-ohmspire-studio.py
Optionally set CHROMIUM and STUDIO_URL for the browser and test origin.
"""
import json
import os

from playwright.sync_api import expect, sync_playwright

URL = os.environ.get("STUDIO_URL", "http://127.0.0.1:8765/ohmspire/circuit-studio/")


def ask(page, query):
    page.locator("#studio-ask").fill(query)
    page.locator("#studio-ask-go").click()
    expect(page.locator("#panel")).to_have_attribute("data-stage", "shown")
    expect(page.locator("#studio-ask-go")).to_be_enabled()


def export(page, fmt):
    page.locator("#fixture-export summary").click()
    with page.expect_download() as download:
        page.locator(f'#fixture-export [data-export="{fmt}"]').click()
    return download.value.path().read_bytes()


def boot(browser, page_setup=None):
    page = browser.new_page(accept_downloads=True, reduced_motion="reduce")
    if page_setup:
        page_setup(page)
    assert page.goto(URL).ok
    return page


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"))
    print("Chromium", browser.version, flush=True)
    page = boot(browser)
    ask(page, "Simulate a series RL circuit")
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "valid")
    expect(page.locator("#simcard")).to_be_hidden()
    before = json.loads(export(page, "json"))
    assert before["simulation_status"] == "not_run"
    assert export(page, "svg").lstrip().startswith(b"<svg")
    assert export(page, "png").startswith(b"\x89PNG\r\n\x1a\n")
    # Register before clicking to also capture an instantaneous solve.
    page.evaluate("""() => document.addEventListener('simulation:completed',
       e => { window.actual = e.detail; }, { once: true })""")
    for _ in range(20):
        page.locator("#series-run").click()
        if page.locator("#sim-state").inner_text() != "Loading":
            break
        page.wait_for_timeout(250)
    expect(page.locator("#sim-state")).to_have_text("Complete", timeout=15000)
    assert page.locator("#sim-n").inner_text() == "1011"
    assert page.locator("#sim-t").inner_text() == "100.0"
    assert page.locator("#sim-i").inner_text() == "153.808"
    out = page.evaluate("window.actual")
    assert out["version"] == "ngspice-47" and len(out["points"]) == 1011
    assert out["revision"] == page.locator(".workspace").get_attribute("data-revision")
    after = json.loads(export(page, "json"))
    assert after["simulation_status"] == "completed"
    assert {k: v for k, v in after.items() if k != "simulation_status"} == {
        k: v for k, v in before.items() if k != "simulation_status"
    }
    print("Series RL:", out["version"], len(out["points"]), out["points"][-1],
          "deck:", out["deckHash"], "binary:", out["engineHash"], flush=True)
    # Simulate the existing graph-input event without exposing its hidden editor UI.
    page.locator("#graph-request").evaluate("""el => {
      const raw = JSON.parse(el.value);
      raw.graph.components.find(c => c.type === 'resistor').value = "47 Ω";
      el.value = JSON.stringify(raw);
      el.dispatchEvent(new Event('input', {bubbles:true}));
    }""")
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "invalid")
    expect(page.locator("#fixture-export")).to_be_hidden()
    expect(page.locator("#simcard")).to_be_hidden(timeout=1500)
    expect(page.locator("#sim-line")).to_have_attribute("points", "")
    page.locator("#fixture-restore").evaluate("el => el.click()")
    expect(page.locator(".workspace")).to_have_attribute("data-integrity", "valid")
    assert json.loads(export(page, "json"))["simulation_status"] == "not_run"
    print("Revision invalidation, restore and SVG/PNG/JSON exports: PASS", flush=True)

    for query in ("buck converter", "bridge rectifier", "common-emitter amplifier",
                  "Schmitt oscillator", "low-side motor driver", "AND gate"):
        ask(page, query)
        assert json.loads(export(page, "json"))["simulation_status"] == "not_supported"
        page.locator("#series-run").click()
        expect(page.locator("#sim-state")).to_have_text("Not available")
        assert page.locator("#sim-line").get_attribute("points") == ""
    print("Six existing schematic-only routes: PASS", flush=True)
    page.close()

    blocked = boot(browser, lambda p: p.route("**/ngspice.wasm", lambda r: r.abort()))
    ask(blocked, "series RL circuit")
    # Startup failure happens before the first run. Clicking should explain the
    # failure rather than show a permanent Loading state.
    expect(blocked.locator("#series-status")).to_contain_text("could not start")
    blocked.locator("#series-run").click()
    expect(blocked.locator("#sim-state")).to_have_text("Failed")
    assert json.loads(export(blocked, "json"))["simulation_status"] == "not_run"
    print("Unavailable solver: clear error, no fabricated result: PASS")
    browser.close()
