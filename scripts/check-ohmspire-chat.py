"""Steps 1–5 pass tests against the unmodified static visitor page in Chromium.

From the repository root, with Playwright available:
  CHROMIUM=/path/to/chromium EVIDENCE_DIR=/tmp/step1-evidence python scripts/check-ohmspire-chat.py
"""
from contextlib import contextmanager
from functools import partial
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlencode, urlsplit

from playwright.sync_api import expect, sync_playwright

PUBLIC = Path(os.environ.get("PUBLIC_DIR", "public"))
EVIDENCE = os.environ.get("EVIDENCE_DIR")
STUDIO = "/ohmspire/circuit-studio/"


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
        def end_headers(self):
            for key, value in headers.get(urlsplit(self.path).path, []):
                self.send_header(key, value)
            super().end_headers()

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Assets, directory=str(PUBLIC))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


def assert_empty(page, reason="Generate a circuit first"):
    expect(page.locator("#panel-empty-text")).to_be_visible()
    expect(page.locator("#panel-empty-text")).to_have_text(
        "Describe a circuit on the left and Ohmspire will draw it here."
    )
    expect(page.locator("#schematic > *")).to_have_count(0)
    expect(page.get_by_role("button", name="Simulate", exact=True)).to_be_disabled()
    expect(page.locator("#series-unavailable")).to_have_text(reason)
    expect(page.locator("#series-unavailable")).to_be_visible()
    expect(page.locator("#fixture-export")).to_be_hidden()


def prompt(page, message):
    ask = page.get_by_role("textbox", name="What do you want to build?")
    ask.fill(message)
    ask.press("Enter")
    expect(page.get_by_role("log", name="Circuit chat")).to_contain_text("You: " + message)


def assert_match(page, name, parts):
    log = page.get_by_role("log", name="Circuit chat")
    expect(log).to_contain_text("Ohmspire: Matched " + name)
    for part in parts:
        expect(log).to_contain_text(part)
    assert_empty(page, "Approve the circuit first")


def screenshot(page, label):
    if EVIDENCE:
        directory = Path(EVIDENCE)
        directory.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=directory / f"{label}.png", full_page=True)


with local_site() as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"))
    print("Chromium", browser.version, flush=True)
    for theme in ("light", "dark"):
        page = browser.new_page(color_scheme=theme, viewport={"width": 1440, "height": 1000})
        errors, workers, requests = [], [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("worker", lambda worker: workers.append(worker.url))
        page.on("request", lambda request: requests.append(urlsplit(request.url).path))
        page.add_init_script("""window.integrityStates = [];
            document.addEventListener('DOMContentLoaded', () => {
                const app = document.querySelector('.studio-app');
                new MutationObserver(() => window.integrityStates.push(app.dataset.integrity || 'empty'))
                    .observe(app, {attributeFilter:['data-integrity']});
            });
        """)
        response = page.goto(url + STUDIO)
        assert response.ok and "worker-src 'self'" in response.headers["content-security-policy"]
        assert_empty(page)
        print(f"{theme} 1.1 PASS", flush=True)
        screenshot(page, f"empty-{theme}")
        expect(page.get_by_role("log", name="Circuit chat")).to_be_empty()
        expect(page.locator(".studio-ask-note").first).to_have_text(
            "The AI assistant isn’t live yet: this chat matches keywords to circuits Ohmspire already has."
        )
        print(f"{theme} 1.5 PASS", flush=True)
        prompt(page, "series RL circuit")
        assert_match(page, "Series RL circuit", ("6 V", "470 µH", "39 Ω"))
        print(f"{theme} 1.2 and 1.3 PASS", flush=True)
        screenshot(page, f"series-rl-chat-{theme}")
        proposal = page.get_by_role("region", name="Circuit proposal")
        approve = proposal.get_by_role("button", name="Approve and generate", exact=True)
        expect(proposal).to_contain_text("470 µH")
        expect(approve).to_be_enabled()
        page.wait_for_timeout(10_000)
        assert_empty(page, "Approve the circuit first")
        assert not any(w.endswith("/compiler-worker.js") for w in workers)
        print(f"{theme} 2.1 PASS: waited 10 seconds; nothing drawn", flush=True)

        old = approve.element_handle()
        ask = page.get_by_role("textbox", name="What do you want to build?")
        ask.fill("bridge rectifier")
        expect(approve).to_be_disabled()
        assert float(approve.evaluate("button => getComputedStyle(button).opacity")) < 1
        expect(proposal.get_by_role("status")).to_contain_text("Proposal withdrawn")
        screenshot(page, f"proposal-withdrawn-{theme}")
        assert_empty(page)
        ask.press("Enter")
        assert_match(page, "full-wave bridge rectifier", ("9 V RMS",))
        expect(approve).to_be_enabled()
        old.dispatch_event("click")
        assert not any(w.endswith("/compiler-worker.js") for w in workers)
        approve.dispatch_event("click")  # an untrusted scripted click cannot approve
        assert not any(w.endswith("/compiler-worker.js") for w in workers)
        print(f"{theme} 2.3 PASS: draft withdrew the old card; Send replaced it", flush=True)

        approve.focus()
        approve.press("Enter")
        expect(approve).to_be_disabled()
        expect(proposal.get_by_role("status")).to_contain_text("Schematic valid. Ready to simulate.")
        expect(page.locator("#schematic .drawing svg")).to_have_count(1)
        expect(page.locator("#series-unavailable")).to_have_text("Ready to simulate")
        expect(page.get_by_role("button", name="Simulate", exact=True)).to_be_enabled()
        states = page.evaluate("window.integrityStates")
        assert states.index("drawing") < states.index("checking") < states.index("valid"), states
        assert any(w.endswith("/compiler-worker.js") for w in workers), workers
        workers.clear()
        screenshot(page, f"approved-and-checked-{theme}")
        print(f"{theme} 2.2 / 3.1 / 3.2 / 3.4 PASS: {states}", flush=True)

        for unknown in ("hello", "design me a 5 V phone charger", "<b>hello</b>", "lay out a PCB for a buck converter"):
            prompt(page, unknown)
            log = page.get_by_role("log", name="Circuit chat")
            expect(log).to_contain_text(
                "Today I can match a Series RL circuit, buck converter, bridge rectifier, common-emitter amplifier, "
                "Schmitt-trigger RC oscillator, low-side DC motor driver, or two-input AND gate."
            )
            expect(log.locator("ul, b")).to_have_count(0)
            expect(page.get_by_role("button", name="Approve and generate")).to_have_count(0)
            assert_empty(page)
        print(f"{theme} 1.4 PASS", flush=True)

        chips = page.get_by_role("button", name="Try an example: Series RL", exact=True)
        expect(page.locator(".studio-chips button")).to_have_count(1)
        chips.click()
        expect(page.locator("#studio-ask")).to_have_value("series RL circuit")
        assert_match(page, "Series RL circuit", ("6 V", "470 µH", "39 Ω"))
        assert not any(w.endswith("/compiler-worker.js") for w in workers)
        for control in ("#series-load", "#fixture", "#graph-generate", "#fixture-restore"):
            expect(page.locator(control)).to_have_count(0)
        print(f"{theme} single chip; no direct-draw visitor controls PASS", flush=True)

        for key, name, part in (
            ("buck converter", "P-channel asynchronous buck", "100 µH"),
            ("bridge rectifier", "full-wave bridge rectifier", "9 V RMS"),
            ("common-emitter amplifier", "common-emitter amplifier", "82 kΩ"),
            ("Schmitt oscillator", "Schmitt-trigger RC oscillator", "SN74LVC1G14"),
            ("low-side motor driver", "low-side DC motor driver", "100 Ω"),
            ("AND gate", "powered two-input AND gate", "SN74LVC1G08"),
        ):
            prompt(page, key)
            assert_match(page, name, (part,))

        for arg, name in (
            ({"example": "series-rl"}, "Series RL circuit"),
            ({"ask": "bridge rectifier", "example": "bridge"}, "full-wave bridge rectifier"),
        ):
            page.goto(url + STUDIO + "?" + urlencode(arg))
            assert_match(page, name, ())
            assert not urlsplit(page.url).query
            assert not any(w.endswith("/compiler-worker.js") for w in workers)
        page.goto(url + STUDIO)
        def broken_worker(route):
            response = route.fetch()
            source = response.text().replace(
                "postMessage(JSON.stringify(candidate));",
                "candidate.svg = candidate.svg.replace(/<line\\b[^>]*>/, ''); postMessage(JSON.stringify(candidate));",
            )
            route.fulfill(response=response, body=source)
        page.route("**/compiler-worker.js", broken_worker)
        page.get_by_role("button", name="Try an example: Series RL", exact=True).click()
        page.get_by_role("button", name="Approve and generate").click()
        expect(page.get_by_role("region", name="Circuit proposal").get_by_role("status")).to_have_text(
            "Check failed: Dangling wire endpoint"
        )
        expect(page.locator("#schematic svg")).to_have_count(0)
        expect(page.get_by_role("button", name="Simulate", exact=True)).to_be_disabled()
        expect(page.locator("#fixture-export")).to_be_hidden()
        screenshot(page, f"failed-check-{theme}")
        workers.clear()
        print(f"{theme} 3.3 PASS: broken rendered wire never displayed or exported", flush=True)

        assert not errors, errors
        assert not workers, workers
        assert not any(path.endswith(("fixture-review.js", "ngspice.wasm")) for path in requests)
        print(f"{theme} six fixture chats, landing handoffs, no solver Worker, no page errors PASS", flush=True)
        page.unroute("**/compiler-worker.js", broken_worker)
        page.goto(url + STUDIO)
        simulate = page.get_by_role("button", name="Simulate", exact=True)
        expect(simulate).to_be_disabled()
        page.get_by_role("button", name="Try an example: Series RL", exact=True).click()
        expect(simulate).to_be_disabled()
        page.get_by_role("button", name="Approve and generate").click()
        expect(simulate).to_be_enabled()
        assert not any(path.endswith("ngspice.wasm") for path in requests)
        simulate.click()
        expect(page.locator("#sim-state")).to_have_text("Complete", timeout=28000)
        expect(page.locator("#sim-i")).to_have_text("153.808")
        expect(page.locator("#sim-t")).to_have_text("100.0")
        expect(page.locator("#sim-n")).to_have_text("1011")
        expect(page.locator("#sim-msg")).to_contain_text("ngspice-47 computed 1011 samples")
        screenshot(page, f"series-rl-completed-{theme}")
        page.get_by_text("Export", exact=True).click()
        with page.expect_download() as dl:
            page.get_by_role("button", name="Circuit project .json", exact=True).click()
        project = json.loads(dl.value.path().read_text())
        assert project["simulation_status"] == "completed"
        provenance = project["simulation_provenance"]
        assert set(provenance) == {"circuit_revision", "run_id", "deck_sha256", "profile_id",
                                   "engine_sha256", "engine_version", "sample_count"}
        assert provenance["circuit_revision"] == page.locator(".studio-app").get_attribute("data-revision")
        assert provenance["run_id"] == int(page.locator("#series-results").get_attribute("data-run-id"))
        assert provenance["sample_count"] == 1011
        assert provenance["deck_sha256"] == "07fbe8f7c7fe2113999eaf1a99d270c91ef32518adc695df245dc57fbcfaec00"
        print(f"{theme} 4.1 / 4.2 PASS: {provenance}", flush=True)
        ask.fill("bridge rectifier")
        expect(page.locator("#simcard")).to_be_hidden()
        expect(page.locator("#sim-line")).to_have_attribute("points", "")
        expect(page.locator("#series-results")).to_have_text("")
        assert_empty(page)
        ask.press("Enter")
        page.get_by_role("button", name="Approve and generate").click()
        expect(simulate).to_be_enabled()
        simulate.click()
        expect(page.locator("#sim-state")).to_have_text("Complete", timeout=28000)
        expect(page.locator("#sim-i")).to_have_text("10.654")
        expect(page.locator("#sim-t")).to_have_text("100.0")
        expect(page.locator("#sim-n")).to_have_text("1029")
        expect(page.locator("#sim-i + small")).to_have_text("V")
        expect(page.locator("#sim-t + small")).to_have_text("ms")
        expect(page.locator("#sim-msg")).to_contain_text("50 Hz assumed; generic silicon diodes")
        screenshot(page, f"bridge-completed-{theme}")
        page.get_by_text("Export", exact=True).click()
        with page.expect_download() as dl:
            page.get_by_role("button", name="Circuit project .json", exact=True).click()
        bridge = json.loads(dl.value.path().read_text())
        assert bridge["simulation_status"] == "completed"
        proof = bridge["simulation_provenance"]
        assert set(proof) == set(provenance)
        assert proof["circuit_revision"] == page.locator(".studio-app").get_attribute("data-revision")
        assert proof["profile_id"] == "bridge-rectifier-transient-v1"
        assert proof["sample_count"] == 1029
        assert proof["deck_sha256"] == "296081191f39b97f90e65cdb7bad63070f0118e55e831c955de6b41ea0760183"
        print(f"{theme} Step 5 bridge PASS: {proof}", flush=True)
        ask.fill("buck converter")
        expect(page.locator("#sim-line")).to_have_attribute("points", "")
        expect(page.locator("#series-results")).to_have_text("")
        expect(simulate).to_be_disabled()
        ask.press("Enter")
        page.get_by_role("button", name="Approve and generate").click()
        expect(page.locator("#series-unavailable")).to_have_text("Ready to simulate")
        print(f"{theme} stale result cleared on new approved circuit", flush=True)
        for query, key, samples, unit, note in (
            ("buck converter", "buck", 2001, "V", "50 kHz PWM"),
            ("common-emitter amplifier", "amplifier", 1001, "V", "generic BJT"),
            ("Schmitt oscillator", "oscillator", 1601, "V", "functional logic"),
            ("low-side motor driver", "motor", 1601, "A", "generic 12 V motor"),
            ("AND gate", "logic", 1601, "V", "functional logic"),
        ):
            if key != "buck":
                prompt(page, query)
                assert_empty(page, "Approve the circuit first")
                page.get_by_role("button", name="Approve and generate").click()
            expect(proposal.get_by_role("status")).to_contain_text(note)
            expect(page.locator("#schematic .drawing svg")).to_have_count(1)
            expect(simulate).to_be_enabled()
            simulate.click()
            expect(page.locator("#sim-state")).to_have_text("Complete", timeout=28000)
            expect(page.locator("#sim-n")).to_have_text(str(samples))
            expect(page.locator("#sim-i + small")).to_have_text(unit)
            expect(page.locator("#sim-msg")).to_contain_text(note)
            assert "NaN" not in page.locator("#sim-line").get_attribute("points")
            screenshot(page, f"{key}-completed-{theme}")
            page.get_by_text("Export", exact=True).click()
            with page.expect_download() as dl:
                page.get_by_role("button", name="Circuit project .json", exact=True).click()
            current = json.loads(dl.value.path().read_text())
            assert current["simulation_status"] == "completed"
            proof = current["simulation_provenance"]
            assert proof["profile_id"] == "checked-graph-transient-v1"
            assert proof["circuit_revision"] == page.locator(".studio-app").get_attribute("data-revision")
            assert proof["sample_count"] == samples and note in current["simulation_assumptions"]
            print(f"{theme} {key} PASS: {proof}, final {page.locator('#sim-i').inner_text()} {unit}", flush=True)


        graph_input = json.loads(Path("tests/fixtures/ohmspire-rc-project.json").read_text())
        def approve_project(source):
            ask.fill(json.dumps(source, ensure_ascii=False))
            ask.press("Enter")
            expect(proposal).to_contain_text("Review the supplied graph for Fresh RC low pass")
            assert_empty(page, "Approve the circuit first")
            page.get_by_role("button", name="Approve and generate").click()
        approve_project(graph_input)
        expect(simulate).to_be_enabled()
        expect(page.locator("#series-unavailable")).to_have_text("Ready to simulate")
        expect(page.locator("#schematic .drawing svg")).to_have_count(1)
        simulate.click()
        expect(page.locator("#sim-state")).to_have_text("Complete", timeout=28000)
        expect(page.locator("#sim-i")).to_have_text("5.000")
        expect(page.locator("#sim-n")).to_have_text("1001")
        screenshot(page, f"unseen-rc-completed-{theme}")
        page.get_by_text("Export", exact=True).click()
        with page.expect_download() as dl:
            page.get_by_role("button", name="Circuit project .json", exact=True).click()
        custom = json.loads(dl.value.path().read_text())
        assert custom["design_inputs"] == graph_input["graph"]
        assert custom["simulation_status"] == "completed"
        print(f"{theme} unseen structured RC approved, checked, simulated and exported: {custom['simulation_provenance']}", flush=True)
        graph_input["graph"]["components"][0]["value"] = "31 V"
        approve_project(graph_input)
        expect(proposal.get_by_role("status")).to_contain_text("Schematic valid. Simulation blocked: VSTEP is outside the supported value range (0.001–30 V).")
        expect(page.locator("#schematic .drawing svg")).to_have_count(1)
        expect(simulate).to_be_disabled()
        expect(page.locator("#series-unavailable")).to_have_text(
            "Simulation blocked: VSTEP is outside the supported value range (0.001–30 V).")
        expect(page.locator("#series-unavailable")).to_be_visible()
        assert page.locator("#simcard").is_hidden()
        page.get_by_text("Export", exact=True).click()
        with page.expect_download() as dl:
            page.get_by_role("button", name="Circuit project .json", exact=True).click()
        unsupported = json.loads(dl.value.path().read_text())
        assert unsupported["simulation_status"] == "not_supported"
        assert "simulation_provenance" not in unsupported
        graph_input["graph"]["components"][0]["pins"]["P"] = "DANGLING"
        approve_project(graph_input)
        expect(proposal.get_by_role("status")).to_contain_text("I couldn’t draw that circuit.")
        expect(page.locator("#schematic svg")).to_have_count(0)
        expect(simulate).to_be_disabled()
        print(f"{theme} unsupported graph remained schematic-only; invalid graph never displayed", flush=True)

        # No structured input: a visitor can test both sides of the gate
        # by changing the supply on the same proposal before approving.
        for volts in ("31 V", "7 V"):
            page.get_by_role("button", name="Try an example: Series RL", exact=True).click()
            assert_empty(page, "Approve the circuit first")
            proposal.get_by_role("button", name="Edit values").click()
            rail = proposal.get_by_role("textbox", name="VRAIL (DC supply):")
            expect(rail).to_have_value("6 V")
            approve_edit = proposal.get_by_role("button", name="Approve and generate")
            rail.fill("31 A")
            expect(approve_edit).to_be_disabled()
            expect(proposal.get_by_role("status")).to_contain_text("valid value and unit for VRAIL")
            expect(rail).to_have_attribute("aria-invalid", "true")
            rail.fill(volts.split()[0])  # Bare number inherits V.
            expect(approve_edit).to_be_enabled()
            assert_empty(page, "Approve the circuit first")
            approve_edit.click()
            expect(rail).to_have_attribute("readonly", "")
            expect(rail).to_have_value(volts)
            expect(page.locator("#schematic .drawing svg")).to_have_count(1)
            expect(page.locator("#schematic .drawing svg")).to_contain_text(volts)
            if volts == "31 V":
                expect(simulate).to_be_disabled()
                expect(page.locator("#series-unavailable")).to_have_text(
                    "Simulation blocked: VRAIL is outside the supported value range (0.001–30 V).")
                expect(page.locator("#series-unavailable")).to_be_visible()
                expect(page.locator("#simcard")).to_be_hidden()
            else:
                expect(simulate).to_be_enabled()
                expect(page.locator("#series-unavailable")).to_have_text("Ready to simulate")
                simulate.click()
                expect(page.locator("#sim-state")).to_have_text("Complete", timeout=28000)
                expect(page.locator("#sim-i")).to_have_text("7.000")
            screenshot(page, f"edited-series-rl-{volts.split()[0]}-{theme}")
            page.get_by_text("Export", exact=True).click()
            with page.expect_download() as dl:
                page.get_by_role("button", name="Circuit project .json", exact=True).click()
            edited = json.loads(dl.value.path().read_text())
            rail_graph = next(c for c in edited["design_inputs"]["components"] if c["ref"] == "VRAIL")
            assert rail_graph == {"ref": "VRAIL", "type": "vdc", "value": volts, "pins": {"P": "SUPPLY", "N": "0"}}
            assert edited["simulation_status"] == ("not_supported" if volts == "31 V" else "completed")
            assert ("simulation_provenance" in edited) == (volts == "7 V")
            print(f"{theme} edited Series RL {volts} via proposal: {edited['simulation_status']}", flush=True)

        page.get_by_role("button", name="Try an example: Series RL", exact=True).click()
        proposal.get_by_role("button", name="Edit values").click()
        proposal.get_by_role("textbox", name="RDAMP (resistor):").fill("-1")
        approve_edit = proposal.get_by_role("button", name="Approve and generate")
        expect(approve_edit).to_be_enabled()
        approve_edit.click()
        expect(proposal.get_by_role("status")).to_contain_text("I couldn’t draw that circuit.")
        expect(simulate).to_be_disabled()
        expect(page.locator("#schematic svg")).to_have_count(0)
        print(f"{theme} negative resistance reaches schematic validation and fails closed", flush=True)

        def delayed_worker(route):
            response = route.fetch()
            source = response.text().replace(
                "postMessage({revision:data.revision,",
                "await new Promise(resolve=>setTimeout(resolve,1800));postMessage({revision:data.revision,",
            )
            route.fulfill(response=response, body=source)
        page.route("**/series-worker.js", delayed_worker)
        page.goto(url + STUDIO)
        page.get_by_role("button", name="Try an example: Series RL", exact=True).click()
        page.get_by_role("button", name="Approve and generate").click()
        simulate.click()
        expect(page.locator("#series-unavailable")).to_have_text("Simulation running")
        expect(simulate).to_be_disabled()
        page.get_by_role("button", name="Cancel", exact=True).click()
        expect(page.locator("#sim-state")).to_have_text("Cancelled")
        page.wait_for_timeout(2500)  # Beyond the deliberately delayed worker response.
        expect(page.locator("#sim-line")).to_have_attribute("points", "")
        expect(page.locator("#series-results")).to_have_text("")
        expect(simulate).to_be_enabled()
        expect(page.locator("#schematic .drawing svg")).to_have_count(1)
        print(f"{theme} 4.3 PASS: Cancel kept the checked drawing and rejected the delayed result", flush=True)
        assert not errors, errors
        page.close()

    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.goto(url + STUDIO)
    expect(page.locator(".phone-note")).to_be_visible()
    expect(page.locator(".studio-app")).to_be_hidden()
    screenshot(page, "mobile-width-existing-notice")
    print("390 CSS px Chromium emulation: existing larger-screen notice preserved", flush=True)
    browser.close()
