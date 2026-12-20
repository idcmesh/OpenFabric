"""Exercise the local production preview with a temporary macOS SafariDriver session."""
import base64
import json
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import build_opener, ProxyHandler, Request

DRIVER = 'http://127.0.0.1:4444'
SITE = 'http://127.0.0.1:4175'
MAIN = '/gpu-fabric-planner/'
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'test-results' / 'safari'
ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'
client = build_opener(ProxyHandler({}))


def request(method, path, payload=None):
    body = None if payload is None else json.dumps(payload).encode()
    req = Request(DRIVER + path, method=method, data=body,
                  headers={'Content-Type': 'application/json'})
    try:
        with client.open(req, timeout=5 if path == '/status' else 50) as response:
            return json.load(response)['value']
    except HTTPError as err:
        raise RuntimeError(f'{method} {path}: {err.code} {err.read().decode()[:700]}') from err


def run():
    try:
        status = request('GET', '/status')
        print('SafariDriver', status, flush=True)
    except (URLError, RuntimeError, TimeoutError, ValueError, KeyError) as err:
        sys.exit(f'{DRIVER}/status unavailable: {err}')
    if not status.get('ready'):
        sys.exit('SafariDriver is not ready for a new session.')
    with client.open(SITE + MAIN, timeout=5) as preview:
        if preview.status != 200 or b'<title>GPU Fabric Planner' not in preview.read(1024):
            sys.exit('Local preview unavailable')
    OUT.mkdir(parents=True, exist_ok=True)
    session = request('POST', '/session', {
        'capabilities': {'alwaysMatch': {'browserName': 'safari', 'pageLoadStrategy': 'eager'}}
    })
    prefix = '/session/' + session['sessionId']
    report = {'browser': session['capabilities'].get('browserVersion'), 'checks': [], 'closed': False}

    def post(path, **args):
        return request('POST', prefix + path, args)

    def js(script, *args):
        return post('/execute/sync', script=script, args=list(args))

    def expect(name, expr, timeout=12):
        until = time.monotonic() + timeout
        while time.monotonic() < until:
            value = js('return (' + expr + ')')
            if value:
                print('PASS', name, value, flush=True)
                report['checks'].append([name, value])
                return
            time.sleep(.15)
        raise AssertionError(name + ' · ' + js('return document.body.innerText.slice(0,500)'))

    def click(label):
        elem = js('''return [...document.querySelectorAll("button, a, summary")].find(
          e => e.getClientRects().length && !e.disabled &&
          (e.textContent.trim()===arguments[0] || e.ariaLabel===arguments[0] ||
           e.getAttribute('aria-label')===arguments[0]))''', label)
        if not elem:
            raise AssertionError('Cannot find ' + label)
        js("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", elem)
        post('/element/' + elem[ELEMENT] + '/click')

    def screenshot(name):
        png = base64.b64decode(request('GET', prefix + '/screenshot'))
        if not png.startswith(b'\x89PNG'):
            raise AssertionError('Screenshot not a PNG')
        (OUT / (name + '.png')).write_bytes(png)

    ready = """document.querySelector('.of-output .of-card[aria-busy="false"]') &&
      !document.querySelector('.of-loading') && document.documentElement.scrollWidth<=innerWidth"""
    try:
        for old in ('desktop', 'narrow', 'failure'):
            (OUT / (old + '.png')).unlink(missing_ok=True)
        post('/timeouts', pageLoad=18000)
        post('/window/rect', x=0, y=0, width=1440, height=1000)
        post('/url', url=SITE + MAIN)
        expect('desktop viewport', 'innerWidth>=960 && [innerWidth,innerHeight]')
        expect('quick estimate', ready + """ && document.querySelectorAll('.of-field').length===6 &&
            [...document.querySelectorAll('.of-grid strong')].map(e=>e.textContent).join('|')
             ==='8,192|8,192|411|8,603' && document.querySelector('.of-svg svg')?.getBoundingClientRect().height>60""")
        expect('official calculator', '''document.querySelector('.gfp-footer a:last-child[href^="https://idcmesh.com/tools/"]')?.href ===
          'https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator' ''')
        expect('source repository', '''document.querySelector('.gfp-jump a:last-child')?.href ===
          'https://github.com/idcmesh/OpenFabric' ''')
        screenshot('desktop')
        click('Export BOM')
        expect('quotation link', '''document.querySelector('.gfp-quote a')?.href.startsWith(
          'https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator?intent=pricing#rules=')''')
        click('Export BOM')
        click('Compare Designs')
        expect('comparison', "document.body.innerText.includes('Design A · locked')")
        post('/element', using='css selector', value='[aria-label="GPU quantity"]')
        js("""const el=document.querySelector('[aria-label="GPU quantity"]');
           Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'512');
           el.dispatchEvent(new Event('input',{bubbles:true}))""")
        expect('worker recompute', ready + " && document.querySelector('.of-caption').innerText.includes('512 GPUs')")
        click('Ports')
        expect('virtualized links', """document.querySelector('.of-ports')?.innerText.includes('LNK-1')
                && document.querySelectorAll('.of-ports tbody tr').length<50""")
        click('Engineering Mode')
        click('Lock configuration')
        expect('locked', "document.querySelector('[aria-label=\"GPU quantity\"]')?.disabled")
        click('Unlock configuration')
        click('BOM Audit')
        expect('audit input', "!!document.querySelector('input[accept*=xlsx]')")
        js("""const field=document.querySelector('input[accept*=xlsx]');
           const dt=new DataTransfer();
           dt.items.add(new File(['SKU,Qty\\nItem,2'], 'audit.csv',{type:'text/csv'}));
           field.files=dt.files; field.dispatchEvent(new Event('change',{bubbles:true}));""")
        expect('missing map flagged', "document.body.innerText.includes('Insufficient Data')")
        post('/url', url=SITE + MAIN + '?example=reference-designs')
        expect('reference', "document.body.innerText.includes('All 11 quantities match')")
        post('/url', url=SITE + MAIN)
        expect('reload', ready)
        click('Share design')
        expect('share link', '''document.querySelector('input[aria-label="Share link"]')?.value.includes('/gpu-fabric-planner/#rules=')''')
        link = js('''return document.querySelector('input[aria-label="Share link"]').value''')
        if not link.startswith(SITE + MAIN + '#rules='):
            raise AssertionError('Unexpected share location')
        # Visit a different path first so Safari starts a full navigation
        # when following the copied link, including its design fragment.
        post('/url', url=SITE + '/')
        post('/url', url=link)
        expect('restored link', ready + " && document.body.innerText.includes('8,603')")
        # A same-origin frame provides an exact mobile CSS viewport even when
        # desktop Safari enforces a minimum window width. No device emulation.
        post('/window/rect', width=800, height=960)
        post('/url', url=SITE + MAIN + 'index.html')
        expect('tablet viewport', 'innerWidth<960 && ' + ready + ' && [innerWidth,innerHeight]')
        frame = js("""const f=document.createElement('iframe');
          f.src=arguments[0]; f.style.cssText='display:block;margin:auto;width:390px;height:844px;border:0';
          const wrap=document.createElement('div');
          wrap.style.cssText='position:fixed;inset:0;background:#edf2f8;z-index:99999';
          wrap.append(f); document.body.append(wrap);return f""", SITE + MAIN)
        post('/frame', id=frame)
        expect('narrow viewport', 'innerWidth===390 && ' + ready + ' && [innerWidth,innerHeight]')
        screenshot('narrow')
        click('Ports')
        expect('narrow port table', ready + " && document.querySelector('.of-ports')?.innerText.includes('LNK-1')")
        report['passed'] = True
    except Exception as err:
        report.update(passed=False, error=str(err))
        try:
            screenshot('failure')
        except Exception:
            pass
        raise
    finally:
        try:
            request('DELETE', prefix)
            report['closed'] = True
        finally:
            (OUT / 'results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    run()
