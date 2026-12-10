"""Simulates a school Chromebook where background fetches to Google are blocked (no CORS),
but normal page/script/form loads work. Student page and wall must still work.
Run: python3 tests/e2e_nocors.py"""
import os, subprocess, sys, time, urllib.request, json
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8097
SITE_PORT = 8096
API = f'http://localhost:{PORT}/exec'
failures = []

def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        failures.append(msg)

# The API server sends no CORS headers; the site is served from a different origin (like github.io vs google.com)
api = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'server.js'), str(PORT)], env=dict(os.environ, NO_CORS='1'), stdout=subprocess.PIPE)
site = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'server.js'), str(SITE_PORT)], stdout=subprocess.PIPE)
time.sleep(0.8)
try:
    key = urllib.request.urlopen(f'http://localhost:{PORT}/__reset').read().decode()
    BASE = f'http://127.0.0.1:{SITE_PORT}/'
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chromium')
        page = browser.new_page(viewport={'width': 1366, 'height': 768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(BASE + 'index.html?api=' + API)
        page.wait_for_selector('#compose:not(.hidden)', timeout=40000)
        check(page.inner_text('#wallTitle') == 'Winterlude Shoutouts', 'student page loads the wall even with fetch blocked')
        page.fill('#from', 'Jordan T.')
        page.select_option('#fromBand', '7th Grade Band')
        page.fill('#to', 'Riley P.')
        page.fill('#message', 'Sent through the fallback route!')
        page.click('#stickers [data-k="🎺"]')
        page.click('#send')
        page.wait_for_selector('#success:not(.hidden)', timeout=60000)
        check(True, 'student shoutout sent with fetch blocked')

        # Was it saved exactly once?
        env_list = json.loads(urllib.request.urlopen(urllib.request.Request(API, data=json.dumps({'action': 'adminList', 'key': key}).encode(), method='POST')).read())
        items = env_list['items']
        check(len(items) == 1 and items[0]['message'] == 'Sent through the fallback route!', f'saved exactly once (found {len(items)})')
        check(items[0]['stickers'] == ['🎺'], 'emoji sticker survived the form post')

        # approve + reveal, then the wall must read through the fallback
        urllib.request.urlopen(urllib.request.Request(API, data=json.dumps({'action': 'adminSetStatus', 'key': key, 'ids': [items[0]['id']], 'status': 'Approved'}).encode(), method='POST'))
        cfg = json.loads(urllib.request.urlopen(API + '?action=config').read())
        urllib.request.urlopen(urllib.request.Request(API, data=json.dumps({'action': 'adminUpdateWall', 'key': key, 'wall': cfg['wall']['id'], 'revealed': True}).encode(), method='POST'))
        wall = browser.new_page(viewport={'width': 1366, 'height': 768})
        wall.on('pageerror', lambda e: errors.append(str(e)))
        wall.goto(BASE + 'wall.html?api=' + API)
        wall.wait_for_selector('#gridView .card', timeout=40000)
        check(wall.locator('#gridView .card:visible').count() == 1, 'wall shows approved shoutout with fetch blocked')
        check(not errors, 'no JS errors: ' + '; '.join(errors))
        browser.close()
finally:
    api.terminate(); site.terminate()

print('\nNO-CORS E2E: ' + ('ALL PASSED' if not failures else f'{len(failures)} FAILED'))
sys.exit(1 if failures else 0)
