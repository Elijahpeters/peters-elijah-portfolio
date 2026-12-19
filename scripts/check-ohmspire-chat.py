"""Step 1 and Step 2 pass tests against the unmodified static visitor page in Chromium.

From the repository root, with Playwright available:
  CHROMIUM=/path/to/chromium EVIDENCE_DIR=/tmp/step1-evidence python scripts/check-ohmspire-chat.py
"""
from contextlib import contextmanager
from functools import partial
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
        # Observe the handoff only. The Generate implementation is not in Step 2.
        page.add_init_script("""window.approvalHandoffs = [];
            document.addEventListener('DOMContentLoaded', () => {
                document.querySelector('.studio-app').addEventListener('studio:proposal-approved',
                    event => window.approvalHandoffs.push(event.detail));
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
        assert page.evaluate("window.approvalHandoffs") == []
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
        assert page.evaluate("window.approvalHandoffs") == []
        approve.dispatch_event("click")  # an untrusted scripted click cannot approve
        assert page.evaluate("window.approvalHandoffs") == []
        print(f"{theme} 2.3 PASS: draft withdrew the old card; Send replaced it", flush=True)

        approve.focus()
        approve.press("Enter")
        expect(approve).to_be_disabled()
        expect(proposal.get_by_role("status")).to_contain_text("Proposal approved")
        assert page.evaluate("window.approvalHandoffs") == [{"example": "bridge"}]
        assert_empty(page)
        screenshot(page, f"approved-awaiting-generation-{theme}")
        approve.dispatch_event("click")
        assert page.evaluate("window.approvalHandoffs") == [{"example": "bridge"}]
        page.evaluate("window.approvalHandoffs = []")
        print(f"{theme} 2.2 approval handoff PASS: once, by explicit approval only; actual Generate not present", flush=True)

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
        assert page.evaluate("window.approvalHandoffs") == []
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
            assert page.evaluate("window.approvalHandoffs") == []
        assert not errors, errors
        assert not workers, workers
        assert not any(path.endswith(("fixture-review.js", "simulation-ui.js", "ngspice.wasm")) for path in requests)
        print(f"{theme} six fixture chats, landing handoffs, no compiler/solver Worker, no page errors PASS", flush=True)
        page.close()

    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.goto(url + STUDIO)
    expect(page.locator(".phone-note")).to_be_visible()
    expect(page.locator(".studio-app")).to_be_hidden()
    screenshot(page, "mobile-width-existing-notice")
    print("390 CSS px Chromium emulation: existing larger-screen notice preserved", flush=True)
    browser.close()
