"""End-to-end check: student sends styled shoutouts (with a drawing), director approves, wall reveals.
Run:  python3 tests/e2e.py   (starts tests/server.js itself; screenshots go to tests/shots/)"""
import os, subprocess, sys, time, urllib.request, json
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'tests', 'shots')
os.makedirs(SHOTS, exist_ok=True)
PORT = int(os.environ.get('PORT', '8099'))
WALL = os.environ.get('WALL', 'wall.html')  # WALL=beta/wall.html tests the test version
BASE = f'http://localhost:{PORT}/'
API = f'?api=http://localhost:{PORT}/exec'
failures = []

def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        failures.append(msg)

server = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'server.js'), str(PORT)], stdout=subprocess.PIPE)
time.sleep(0.8)
try:
    key = urllib.request.urlopen(BASE + '__reset').read().decode()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chromium')
        # ---------- Student (Chromebook size) ----------
        page = browser.new_page(viewport={'width': 1366, 'height': 768})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(BASE + 'index.html' + API)
        page.wait_for_selector('#compose:not(.hidden)')
        check(page.inner_text('#wallTitle') == 'Winterlude Shoutouts', 'student page shows wall title')

        def send(frm, band, cat, to, msg, card, ink, font, stickers, draw=False):
            page.fill('#from', frm)
            page.select_option('#fromBand', band)
            page.click(f'#cats [data-k="{cat}"]')
            if cat == 'band':
                page.select_option('#toBand', to)
            else:
                page.fill('#to', to)
            page.fill('#message', msg)
            page.click(f'#cardColors [data-k="{card}"]')
            page.click(f'#inkColors [data-k="{ink}"]')
            page.click(f'#fonts [data-k="{font}"]')
            for s in stickers:
                page.click(f'#stickers [data-k="{s}"]')
            if draw:
                page.click('#drawToggle')
                page.click('#drawColors [data-k="red"]')
                page.locator('#drawCanvas').scroll_into_view_if_needed()
                box = page.locator('#drawCanvas').bounding_box()
                # a star-ish zigzag and a smile
                x0, y0, w, h = box['x'], box['y'], box['width'], box['height']
                page.mouse.move(x0 + w * .2, y0 + h * .7); page.mouse.down()
                for i, (fx, fy) in enumerate([(.3, .2), (.4, .7), (.5, .2), (.6, .7), (.7, .2), (.8, .7)]):
                    page.mouse.move(x0 + w * fx, y0 + h * fy, steps=8)
                page.mouse.up()
                page.click('#drawColors [data-k="blue"]')
                page.click('#drawSizes [data-k="16"]')
                page.locator('#drawCanvas').scroll_into_view_if_needed()
                box = page.locator('#drawCanvas').bounding_box()
                x0, y0, w, h = box['x'], box['y'], box['width'], box['height']
                page.mouse.move(x0 + w * .25, y0 + h * .85); page.mouse.down()
                page.mouse.move(x0 + w * .5, y0 + h * .95, steps=10)
                page.mouse.move(x0 + w * .75, y0 + h * .85, steps=10)
                page.mouse.up()
            return page

        send('Jordan T.', '7th Grade Band', 'person', 'Riley P.', 'Your flute solo in Winter Wonder was so smooth. You made the whole band sound better!',
             'pink', 'purple', 'marker', ['🎺', '🔥'], draw=True)
        check(page.locator('#preview .card-drawing path').count() == 2, 'preview shows the 2-stroke drawing')
        page.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-1-student-compose.png'), full_page=True)
        page.click('#send')
        page.wait_for_selector('#success:not(.hidden)')
        check('1 shoutout' in page.inner_text('#sentCount'), 'success screen counts sends')
        page.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-2-student-sent.png'))

        page.click('#another')
        check(page.input_value('#from') == 'Jordan T.', 'name stays filled for the next shoutout')
        check(page.input_value('#message') == '', 'message cleared for the next shoutout')
        # self-shoutout blocked on the client
        page.click('#cats [data-k="person"]'); page.fill('#to', 'jordan'); page.fill('#message', 'I did great')
        page.click('#send')
        check('someone other than you' in page.inner_text('#error'), 'self-shoutout is blocked')

        samples = [
            ('Ava M.', '8th Grade Band', 'section', 'The low brass', 'That opening chord in Frost Fanfare shook the whole gym!', 'sky', 'navy', 'hand', ['🎶']),
            ('Marcus L.', '6th Grade Beginning Band', 'band', '8th Grade Band', 'You sounded like a high school band. I want to sound like that someday!', 'mint', 'forest', 'neat', ['👏', '🏆', '⭐']),
            ('Sofia R.', '6th Grade Intermediate Band', 'narrator', 'Kendall B.', 'Your narration was clear and confident!', 'yellow', 'crimson', 'hand', ['💜']),
            ('Eli W.', '8th Grade Band', 'person', 'Dev S.', 'lol you squeaked but it was still good', 'lavender', 'black', 'neat', []),
            ('Nia C.', '7th Grade Band', 'other', 'The stage crew', 'Thanks for setting up all the chairs and stands so fast!', 'peach', 'brown', 'marker', ['🙌']),
            ('Caleb H.', '7th Grade Band', 'section', 'Percussion', 'The snow sleigh bells were perfect!!', 'lime', 'teal', 'hand', ['🥁', '❄️']),
        ]
        for s in samples:
            send(*s)
            page.click('#send')
            page.wait_for_selector('#success:not(.hidden)')
            page.click('#another')

        # draft survives a reload (crashed Chromebook)
        page.fill('#to', 'Draft Person'); page.fill('#message', 'This is a draft I was typing')
        page.wait_for_timeout(400)
        page.reload(); page.wait_for_selector('#compose:not(.hidden)')
        check(page.input_value('#message') == 'This is a draft I was typing', 'draft survives a page reload')
        check(not errors, 'no JS errors on student page: ' + '; '.join(errors))

        # ---------- Phone-size student view ----------
        m = browser.new_page(viewport={'width': 390, 'height': 844})
        m.goto(BASE + 'index.html' + API); m.wait_for_selector('#compose:not(.hidden)')
        m.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-3-student-mobile.png'))
        m.close()

        # ---------- Wall before reveal ----------
        wall = browser.new_page(viewport={'width': 1920, 'height': 1080})
        wall.goto(BASE + WALL.replace('.html', '') + API)  # GitHub Pages also serves wall.html at /wall
        wall.wait_for_selector('#closedView:not(.hidden)')
        check(wall.inner_text('#sendUrl') == f'localhost:{PORT}/', 'QR link points to the student page even when wall opened without .html')
        wall.goto(BASE + WALL + API)
        wall.wait_for_selector('#closedView:not(.hidden)')
        check(wall.inner_text('#sendUrl') == f'localhost:{PORT}/', 'QR link points to the student page from wall.html')
        check(wall.locator('#gridView .card').count() == 0, 'wall hidden before reveal')
        check(wall.locator('#qrBig svg').count() == 1, 'big QR code shown while wall is closed')
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-4-wall-closed.png'))

        # ---------- Director ----------
        admin = browser.new_page(viewport={'width': 1366, 'height': 900})
        aerr = []
        admin.on('pageerror', lambda e: aerr.append(str(e)))
        admin.goto(BASE + 'admin.html' + API)
        admin.fill('#key', 'WRONG-KEY'); admin.click('#loginBtn')
        admin.wait_for_selector('#loginError:not(.hidden)')
        check('not right' in admin.inner_text('#loginError'), 'wrong key rejected')
        admin.fill('#key', key); admin.click('#loginBtn')
        admin.wait_for_selector('#mainView:not(.hidden)')
        admin.wait_for_selector('.qitem')
        check(admin.inner_text('#nPending') == '7', 'director sees 7 pending')
        check(admin.locator('.flag').count() >= 2, 'flags shown (lol/squeaked, drawing)')
        admin.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-5-director-pending.png'), full_page=True)
        admin.click('#approveClean')
        admin.wait_for_timeout(500)
        check(admin.inner_text('#nApproved') == '5', 'approve-all-without-flags approved 5')
        # approve the drawing one, hide the "lol" one
        admin.locator('.qitem', has_text='Riley P.').get_by_role('button', name='✔ Approve').click()
        admin.wait_for_timeout(300)
        admin.locator('.qitem', has_text='Dev S.').get_by_role('button', name='✖ Hide').click()
        admin.wait_for_timeout(300)
        check(admin.inner_text('#nApproved') == '6' and admin.inner_text('#nHidden') == '1', 'manual approve and hide')
        admin.click('#revealToggle')
        admin.wait_for_timeout(500)
        import datetime as _dt
        in14 = (_dt.date.today() + _dt.timedelta(days=14)).isoformat()
        admin.wait_for_selector('#publicRow:not(.hidden)')
        check(admin.input_value('#publicUntil') == in14, 'revealing shows public-until date 14 days out (' + admin.input_value('#publicUntil') + ')')
        check('until' in admin.inner_text('#publicNote'), 'public-until note explains who can see it')
        in3 = (_dt.date.today() + _dt.timedelta(days=3)).isoformat()
        admin.fill('#publicUntil', in3); admin.dispatch_event('#publicUntil', 'change')
        admin.wait_for_timeout(700)
        check(admin.input_value('#publicUntil') == in3, 'director can change the public-until date')
        admin.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-5b-director-public-until.png'))
        check(not aerr, 'no JS errors on director page: ' + '; '.join(aerr))

        # ---------- Wall after reveal ----------
        wall.reload()
        wall.wait_for_selector('#gridView .card')
        check(wall.locator('#gridView .card').count() == 6, 'wall shows the 6 approved cards')
        check('Dev S.' not in wall.inner_text('#gridView'), 'hidden card not on wall')
        check(wall.locator('#gridView .card-drawing path').count() == 2, 'drawing renders on wall')
        check(wall.locator('#qrBadge:not(.hidden) svg').count() == 1, 'QR badge shown on revealed wall while shoutouts are open')
        wall.click('#qrClose')
        check(wall.locator('#qrBadge.hidden').count() == 1, 'QR badge can be hidden')
        wall.click('#qrBtn')
        check(wall.locator('#qrBadge:not(.hidden)').count() == 1, 'QR button brings it back')
        wall.wait_for_timeout(600)
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-6-wall-grid.png'))
        wall.fill('#search', 'riley'); wall.wait_for_timeout(500)
        check(wall.locator('#gridView .card:visible').count() == 1, 'search finds a name')
        wall.fill('#search', ''); wall.wait_for_timeout(500)
        wall.click('#modeBtn')
        wall.wait_for_selector('#spotView .card')
        wall.wait_for_timeout(600)
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-7-wall-spotlight.png'))
        wall.click('#themeToggle')
        wall.click('#modeBtn')
        wall.wait_for_timeout(500)
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-8-wall-light.png'))

        # Live: a new approved shoutout pops onto an open wall without reloading
        wall.click('#themeToggle')
        before = wall.locator('#gridView .card:visible').count()
        page.click('#cats [data-k="person"]'); page.fill('#to', 'Live Test'); page.fill('#message', 'This one should pop in live!')
        page.click('#send'); page.wait_for_selector('#success:not(.hidden)')
        admin.click('#refresh'); admin.wait_for_timeout(500)
        admin.click('.tab[data-tab="Pending"]')
        admin.locator('.qitem', has_text='Live Test').get_by_role('button', name='✔ Approve').click()
        wall.wait_for_selector('#gridView .card.new', timeout=20000)
        check(wall.locator('#gridView .card:visible').count() == before + 1, 'approved shoutout appears live on the wall')
        check('Live Test' in wall.locator('#gridView .card').first.inner_text(), 'newest shoutout is first on the wall')
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-10-wall-live-new.png'))
        wall.click('#fsBtn'); wall.wait_for_timeout(800)
        check(wall.evaluate("document.body.classList.contains('is-fs')"), 'full screen hides the top bar')
        wall.wait_for_timeout(6500)  # bar hides itself
        check(not wall.evaluate("document.body.classList.contains('show-bar')"), 'control bar hides after a few seconds')
        wall.mouse.click(700, 600)  # a tap anywhere on a touch viewboard
        wall.wait_for_timeout(400)
        check(wall.locator('#fsExit').is_visible(), 'tap anywhere shows controls with an Exit button')
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-11-wall-fullscreen.png'))
        # add more cards so Fit all has something to shrink
        for i in range(14):
            urllib.request.urlopen(urllib.request.Request(f'http://localhost:{PORT}/exec', data=json.dumps({'action': 'submit', 'from': f'Student {i}', 'fromBand': '8th Grade Band', 'category': 'person', 'to': f'Friend {i}', 'message': 'Great job at Winterlude! You played your part with confidence and great tone.' * (1 + i % 2), 'card': ['yellow','pink','mint','sky','lavender','peach','lime'][i % 7], 'ink': 'navy', 'font': 'hand'}).encode(), method='POST'))
        ids = [x['id'] for x in json.loads(urllib.request.urlopen(urllib.request.Request(f'http://localhost:{PORT}/exec', data=json.dumps({'action': 'adminList', 'key': key}).encode(), method='POST')).read())['items'] if x['status'] == 'Pending']
        urllib.request.urlopen(urllib.request.Request(f'http://localhost:{PORT}/exec', data=json.dumps({'action': 'adminSetStatus', 'key': key, 'ids': ids, 'status': 'Approved'}).encode(), method='POST'))
        wall.wait_for_function("document.querySelectorAll('#gridView .card').length >= 21", timeout=25000)
        wall.click('#fsBar [data-proxy="fitBtn"]')
        wall.wait_for_timeout(1200)
        fits = wall.evaluate("document.documentElement.scrollHeight <= window.innerHeight + 2")
        check(fits, 'Fit all: every shoutout fits on one screen (no scrolling)')
        wall.wait_for_timeout(6500)
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-12-wall-fit-all.png'))
        # Tap a note to see it big, tap again to close
        wall.locator('#gridView .card', has_text='Riley P.').click()
        wall.wait_for_timeout(500)
        check(wall.locator('#zoomView:not(.hidden) .card').count() == 1, 'tapping a note opens it big')
        zb = wall.locator('#zoomView .card').bounding_box()
        check(zb['height'] <= 1080 and zb['width'] > 800, f"big note fits the screen ({int(zb['width'])}x{int(zb['height'])})")
        wall.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-13-wall-zoom.png'))
        wall.locator('#zoomView .card').click()
        wall.wait_for_timeout(300)
        check(wall.locator('#zoomView.hidden').count() == 1, 'tapping again closes it')
        wall.wait_for_timeout(6500)
        wall.click('#fsHandle'); wall.wait_for_timeout(400)  # ☰ Controls brings the bar back
        wall.click('#fsExit'); wall.wait_for_timeout(500)
        check(not wall.evaluate("document.body.classList.contains('is-fs')"), 'Exit button leaves full screen')

        # Student device view of the revealed wall (Chromebook)
        dev = browser.new_page(viewport={'width': 1366, 'height': 768})
        dev.goto(BASE + WALL + API)
        dev.wait_for_selector('#gridView .card')
        dev.screenshot(path=os.path.join(SHOTS, WALL.replace('/', '-').replace('.html','') + '-9-wall-chromebook.png'))
        browser.close()
finally:
    server.terminate()

print('\nE2E: ' + ('ALL PASSED' if not failures else f'{len(failures)} FAILED'))
sys.exit(1 if failures else 0)
