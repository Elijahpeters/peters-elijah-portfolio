import hashlib, json, os, subprocess, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse, urljoin
ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT/'public'/'ohmspire'
OUT=Path(os.environ.get('EVIDENCE_DIR', ROOT/'a03-local-evidence')).resolve()
(OUT/'captures').mkdir(parents=True,exist_ok=True)
BASE=os.environ.get('WRANGLER_BASE','http://127.0.0.1:18765').rstrip('/')
assert urlparse(BASE).hostname in ('127.0.0.1','localhost'), 'Local Wrangler only'
CSP="default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self'; style-src 'self'; img-src 'self'"
PAGES=['/ohmspire/','/ohmspire/circuit-studio/','/ohmspire/engineering-validation/','/ohmspire/about/']
NAMES=['home','circuit-studio','engineering-validation','about']
AXE=os.environ['AXE_JS']
for folder in ['dist/client/ohmspire','public/ohmspire']:
  assert (ROOT/folder/'index.html').exists(), 'Run npm run build first'
http=[]
class NoRedirect(urllib.request.HTTPRedirectHandler):
  def redirect_request(self, *args, **kwargs): return None
opener=urllib.request.build_opener(NoRedirect())
def request(path,method='GET'):
  req=urllib.request.Request(BASE+path,method=method,data=b'' if method=='POST' else None)
  try: response=opener.open(req,timeout=10)
  except urllib.error.HTTPError as e: response=e
  with response as r:
    b=r.read()
    headers={k:r.headers.get_all(k,[]) for k in ('Content-Security-Policy','Referrer-Policy','Content-Type','Location','Cache-Control')}
    row={'path':path,'method':method,'status':r.status,'headers':headers,'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest() if b else None}
    http.append(row)
    return row,b
def check(path,status,method='GET'):
  row,body=request(path,method)
  assert row['status']==status,(method,path,row)
  return row,body
try:
  for path in PAGES:
    raw=(ASSETS/path.removeprefix('/ohmspire/')/'index.html').read_bytes()
    built=(ROOT/'dist/client'/path.lstrip('/')/'index.html').read_bytes()
    assert raw==built,path
    for q in ('','?a03_review=1',''):
      for method in ('GET','HEAD'):
        row,body=check(path+q,200,method)
        assert row['headers']['Content-Security-Policy']==[CSP] and row['headers']['Referrer-Policy']==['no-referrer'],row
        assert row['headers']['Content-Type'][0].split(';')[0]=='text/html',row
        assert body==(raw if method=='GET' else b''),row
        if body:
          assert b'noindex,nofollow' in body and not any(s in body.lower() for s in [b'data-cf-beacon',b'cloudflareinsights',b'google-analytics',b'/cdn-cgi/rum'])
    for alias in (path.rstrip('/'),path+'index.html'):
      row,body=request(alias)
      assert row['status'] in [301,302,307,308] and urljoin(BASE+alias,row['headers']['Location'][0])==BASE+path,row
    check(path,405,'POST')
  manifest=ROOT/'docs/a03-four-page/APPROVED_ASSETS.sha256'
  types={'.svg':('image/svg+xml',),'.webp':('image/webp',),'.css':('text/css',),'.js':('text/javascript','application/javascript')}
  for line in manifest.read_text().splitlines():
    h,file=line.split('  ',1)
    assert hashlib.sha256((ROOT/'dist/client/ohmspire'/file).read_bytes()).hexdigest()==h,file
    if file.endswith('.html'):continue
    row,body=check('/ohmspire/'+file,200)
    assert row['sha256']==h and row['headers']['Content-Type'][0].split(';')[0] in types[Path(file).suffix],row
    assert not row['headers']['Content-Security-Policy'] and not row['headers']['Referrer-Policy'],row
  for p in ['/_headers','/ohmspire/missing/','/ohmspire/pcb-studio/','/ohmspire/documentation/','/ohmspire/feedback/']:
    row,body=request(p)
    if row['status'] in (301,302,307,308) and p.endswith('/'):
      assert urljoin(BASE+p,row['headers']['Location'][0])==BASE+p.rstrip('/'),row
      assert row['headers']['Content-Security-Policy']!=[CSP]
      row,body=check(p.rstrip('/'),404)
    assert row['status']==404 and row['headers']['Content-Security-Policy']!=[CSP],row
  portfolio=['/','/readme','/projects/circuits','/projects/aurapass','/projects/incubator-carrier','/projects/skyeta','/robots.txt','/sitemap.xml']
  skyeta=['/skyeta','/skyeta/help','/skyeta/privacy','/skyeta/terms']
  for path in portfolio+skyeta:
    row,body=check(path,200)
    assert len(body)>20 and row['headers']['Content-Security-Policy']!=[CSP] and row['headers']['Referrer-Policy']!=['no-referrer'],row
    if path=='/': assert b'href="/ohmspire/"' in body, 'Existing Homepage Ohmspire link missing'
  (OUT/'http-verification.json').write_text(json.dumps(http,indent=2)+'\n')
  data=[]
  with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    vers=browser.version
    expanded=[]
    for w,h,kind in [(1440,960,'desktop'),(390,844,'mobile'),(320,740,'compact')]:
      for theme in ('light','dark'):
        ctx=browser.new_context(viewport={'width':w,'height':h},color_scheme=theme,device_scale_factor=1)
        tab=ctx.new_page();tab.set_default_timeout(8000)
        external=[]; errors=[]; violations=[]
        tab.on('request',lambda r:external.append(r.url) if not r.url.startswith(BASE) else None)
        tab.on('pageerror',lambda err:errors.append(str(err)))
        tab.on('console',lambda msg:violations.append(msg.text) if 'Content Security Policy' in msg.text else None)
        for path,name in zip(PAGES,NAMES):
          tab.goto(BASE+path,wait_until='load')
          assert tab.locator('meta[name=robots]').get_attribute('content')=='noindex,nofollow'
          assert tab.locator('h1').count()==1 and tab.evaluate('document.documentElement.scrollWidth === innerWidth')
          assert tab.locator('#primary .desktop-links a[aria-current=page]').count()==1 and tab.locator('#primary .mobile-links a[aria-current=page]').count()==1
          if kind!='desktop':
            btn=tab.get_by_role('button',name='Navigation menu');btn.click()
            assert btn.get_attribute('aria-expanded')=='true' and tab.get_by_role('link',name='Circuit Studio',exact=True).first.is_visible()
            assert tab.locator('.mobile-links [data-upcoming]').count()==2
            assert tab.locator('.mobile-links [data-upcoming] a,.mobile-links [data-upcoming] button').count()==0
            assert tab.locator('.mobile-links [data-upcoming]').first.is_visible()
            assert tab.locator('.mobile-links li').count()==6
            if name=='home':
              assert tab.locator('.mobile-links li .navword').all_text_contents()==['Home','Circuit Studio','PCB Studio','Engineering Validation','Documentation','About Ohmspire']
            tab.keyboard.press('Escape');assert btn.get_attribute('aria-expanded')=='false' and btn.evaluate('el=>el===document.activeElement')
            btn.press('Enter')
            assert tab.locator('.mobile-links a').first.evaluate('el=>el===document.activeElement')
            tab.keyboard.press('Escape');assert btn.get_attribute('aria-expanded')=='false' and btn.evaluate('el=>el===document.activeElement')
          sel=tab.locator('summary[aria-label="Choose color theme"]');sel.click()
          opposite='dark' if theme=='light' else 'light'
          tab.get_by_role('radio',name=opposite.title()).check()
          assert tab.locator('html').get_attribute('data-theme')==opposite
          tab.reload(wait_until='load');assert tab.locator('html').get_attribute('data-theme')==opposite
          sel.click();tab.get_by_role('radio',name='System').check();tab.keyboard.press('Escape')
          assert tab.locator('html').get_attribute('data-theme') is None and sel.evaluate('el=>el===document.activeElement')
          assert tab.evaluate("getComputedStyle(document.documentElement).colorScheme")==theme
          assert not external and not errors and not violations
          a=None
          if AXE:
            tab.evaluate(Path(AXE).read_text())
            a=tab.evaluate("async()=> {let r=await axe.run({runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']});return {violations:r.violations.map(x=>[x.id,x.nodes.map(n=>[n.target,n.failureSummary])]),incomplete:r.incomplete.map(x=>[x.id,x.nodes.map(n=>n.target)])}}")
          assert a is not None and not a['violations'], a
          if name=='home':
            assert tab.locator('h1').evaluate("el=>getComputedStyle(el).fontWeight==='700' && Math.abs(parseFloat(getComputedStyle(el).lineHeight)/parseFloat(getComputedStyle(el).fontSize)-1.12)<0.002")
          if name=='circuit-studio':
            tab.get_by_role('link',name='Startup waveform',exact=True).click()
            assert tab.url.endswith('#waveform')
            tab.get_by_role('link',name='Schematic',exact=True).click()
            assert tab.url.endswith('#schematic')
            if kind!='desktop':
              assert tab.locator('.mobile-legend').is_visible()
              tab.locator('.enlarge summary').click()
              assert tab.locator('.zoom-stage').is_visible() and tab.locator('.zoom-stage').evaluate('el=>el.scrollWidth>el.clientWidth')
              assert tab.evaluate('document.documentElement.scrollWidth === innerWidth')
              tab.locator('.enlarge summary').click()
            tab.evaluate('window.scrollTo(0,0)')
          if name=='engineering-validation':
            if kind!='desktop':
              assert tab.locator('.phone-cases').is_visible() and not tab.locator('.table-wrap').is_visible()
              assert tab.locator('.phone-cases .case-card').count()==6
              assert tab.locator('.phone-cases .case-card .pill.fail').count()==3
              assert tab.locator('.phone-cases .case-card .pill.pass').count()==9
            else:
              assert tab.locator('.table-wrap').is_visible() and not tab.locator('.phone-cases').is_visible()
              assert tab.locator('tbody tr').count()==6
          if kind!='compact' or name in ('engineering-validation','circuit-studio'):
            tab.evaluate('document.activeElement.blur()')
            tab.screenshot(path=str(OUT/'captures'/f'{name}-{kind}-{theme}.jpg'),type='jpeg',quality=87,full_page=True,animations='disabled')
          if kind=='mobile' and name=='home':
            btn.click()
            assert tab.locator('.nav-later').count()==2
            tab.screenshot(path=str(OUT/'captures'/f'nav-mobile-{theme}.jpg'),type='jpeg',quality=85,animations='disabled')
            if AXE:
              ar=tab.evaluate("async()=>{let r=await axe.run('.mobile-links',{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']});return {violations:r.violations.map(x=>x.id),incomplete:r.incomplete.map(x=>x.id)}}")
              expanded.append({'theme':theme,'axe':ar})
              assert not ar['violations'], ar
            tab.keyboard.press('Escape')
            sel.click()
            tab.screenshot(path=str(OUT/'captures'/f'theme-mobile-{theme}.jpg'),type='jpeg',quality=85,animations='disabled')
            tab.keyboard.press('Escape')
          tab.get_by_role('link',name='Ohmspire AI home',exact=True).first.click()
          assert tab.url==BASE+PAGES[0]
          data.append({'page':name,'profile':kind,'theme':theme,'axe':a})
        for path in PAGES:
          tab.goto(BASE+path)
          tab.evaluate("""()=>{window.__cspMarker=false;let s=document.createElement('script');s.textContent='window.__cspMarker=true';document.head.appendChild(s);let st=document.createElement('style');st.textContent=':root{--csp-marker:allowed}';document.head.appendChild(st)}""")
          assert not tab.evaluate("window.__cspMarker") and not tab.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--csp-marker')")
        ctx.close()
    route=browser.new_page(viewport={'width':1440,'height':960})
    route.goto(BASE+'/',wait_until='networkidle')
    close=route.get_by_role('button',name='Close introduction')
    if close.count() and close.is_visible(): close.click()
    link=route.locator('a[href="/ohmspire/"]').first
    assert link.is_visible()
    link.click()
    route.wait_for_url(BASE+'/ohmspire/',timeout=8000)
    route.close()
    browser.close()
  (OUT/'browser-verification.json').write_text(json.dumps({'chromium':vers,'axe_core':'4.11.0' if AXE else None,'pages':data,'expanded_mobile_nav':expanded,'http':'Four HTML routes, GET/HEAD, cache-busted GET/HEAD, canonical redirects, byte integrity, strict headers, missing route and POST checks passed','network':'No off-origin page requests or ordinary-use CSP violations','csp_negative':'Inline script and stylesheet blocked on all four routes in all six profiles'},indent=2)+'\n')
  print(f'{len(http)} HTTP assertions/requests; {len(data)} route/profile checks; Chromium {vers}')
finally:
  if http: (OUT/'http-verification.json').write_text(json.dumps(http,indent=2)+'\n')
