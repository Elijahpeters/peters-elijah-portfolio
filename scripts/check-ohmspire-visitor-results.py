"""Visitor regression with real Chromium and ngspice. Run from the repository root."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


@contextmanager
def local_site():
    headers = {}
    for line in Path('public/_headers').read_text().splitlines():
        if line.startswith('/'):
            entries = headers.setdefault(line, [])
        elif line.startswith('  '):
            entries.append(line.strip().split(': ', 1))

    class Assets(SimpleHTTPRequestHandler):
        def end_headers(self):
            for key, value in headers.get(urlsplit(self.path).path, []):
                if key.lower() != 'content-type':
                    self.send_header(key, value)
            super().end_headers()

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Assets, directory='public')) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}'
        finally:
            server.shutdown()
            thread.join()


def paste(page, circuit):
    page.locator('#studio-input-mode').select_option('netlist')
    page.locator('#studio-ask').fill(circuit)
    page.locator('#studio-ask-go').click()


with local_site() as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'))
    for mobile in (False, True):
        page = browser.new_page(viewport={'width':390 if mobile else 1440,'height':850},
                                is_mobile=mobile, has_touch=mobile, reduced_motion='reduce')
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url+'/ohmspire/circuit-studio/')
        paste(page, '* lab indicator\nV1 in 0 DC 5\nR1 in out 390\nD1 out 0 DRED\n.model DRED D(IS=1e-21 N=2)\n.end')
        expect(page.locator('#studio-ask-out')).to_contain_text('custom .model')
        expect(page.locator('#series-run')).to_be_disabled()

        paste(page, '* loaded divider\nV1 in 0 DC 9\nR1 in out 2k\nR2 out 0 3k\n.op\n.end')
        expect(page.locator('#studio-ask-out')).to_contain_text('.op is not used')
        page.get_by_role('button', name='Approve with these changes').click()
        if mobile:
            page.get_by_role('tab', name='Schematic').click()
        expect(page.locator('#series-run')).to_be_enabled(timeout=15000)
        page.locator('#series-run').click()
        expect(page.locator('#sim-state')).to_have_text('Complete', timeout=30000)
        expect(page.locator('#sim-i')).to_have_text('5.400')
        expect(page.locator('#sim-chart text').first).to_contain_text('V')
        expect(page.locator('#simcard')).to_be_in_viewport()
        if mobile:
            expect(page.get_by_role('tab', name='Simulator')).to_have_attribute('aria-selected', 'true')
        page.locator('#sim-parts').get_by_role('button',name='R1',exact=True).click()
        page.locator('#sim-pick-modes').get_by_role('button',name='Current',exact=True).click()
        expect(page.locator('.sim-nums div').nth(1)).to_contain_text('Current')
        expect(page.locator('#sim-i')).to_have_text('1.800')
        if mobile:
            page.get_by_role('tab', name='Schematic').click()
        page.locator('#fixture-export summary').click()
        expect(page.locator('[data-export=waveform]')).to_be_enabled()
        with page.expect_download() as download:
            page.locator('[data-export=waveform]').click()
        content = json.loads(Path(download.value.path()).read_text())
        assert content['primary_unit']=='V'
        assert abs(content['points'][-1][1]-5.4)<1e-4
        assert any(x['unit']=='A' and x['ref']=='R1' for x in content['traces']['columns'])
        assert not errors, errors
        print(('390px mobile emulation' if mobile else '1440px desktop')+': model refusal, approved transient, visible waveform, current units and actual export PASS',flush=True)
        page.close()
