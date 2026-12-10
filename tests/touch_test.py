"""iPad-style touch test for the drawing pad: one finger draws, two fingers zoom and never draw.
Run: python3 tests/touch_test.py"""
import os, subprocess, sys, time, json
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8094
failures = []

def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        failures.append(msg)

srv = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'server.js'), str(PORT)], stdout=subprocess.PIPE)
time.sleep(0.7)
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chromium')
        ctx = browser.new_context(viewport={'width': 820, 'height': 1180}, has_touch=True, is_mobile=True, device_scale_factor=2)
        page = ctx.new_page()
        page.goto(f'http://localhost:{PORT}/index.html?api=http://localhost:{PORT}/exec')
        page.wait_for_selector('#compose:not(.hidden)')
        page.click('#drawToggle')
        page.locator('#drawCanvas').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        box = page.locator('#drawCanvas').bounding_box()
        cdp = ctx.new_cdp_session(page)
        X, Y, W, H = box['x'], box['y'], box['width'], box['height']

        def touch(kind, pts):
            cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, x, y in pts]})

        def strokes():
            return page.evaluate("(JSON.parse(localStorage.getItem('sw-draft')||'{}').strokes||[]).length")

        # 1) one finger draws a line
        touch('touchStart', [(1, X + W * .2, Y + H * .5)])
        for k in range(1, 11):
            touch('touchMove', [(1, X + W * (.2 + .05 * k), Y + H * .5)])
        touch('touchEnd', [])
        page.wait_for_timeout(500)
        check(strokes() == 1, 'one finger draws a line')
        meter = page.evaluate("parseFloat(document.querySelector('#drawMeter i').style.width)")
        sizes = page.evaluate("(()=>{const s=JSON.parse(localStorage.getItem('sw-draft')).strokes;return [JSON.stringify({s:s}).length, SW.encodeDrawing(s).length]})()")
        print(f'       (line across the pad: old format {sizes[0]} chars, new {sizes[1]} chars; meter {meter}%)')
        check(sizes[1] * 2 < sizes[0], 'drawings saved in the compact format')

        # 2) one finger starts, then a second finger lands and they pinch apart: no line, zoom in
        touch('touchStart', [(1, X + W * .45, Y + H * .45)])
        touch('touchMove', [(1, X + W * .43, Y + H * .44)])
        touch('touchStart', [(1, X + W * .43, Y + H * .44), (2, X + W * .55, Y + H * .55)])
        for k in range(1, 11):
            touch('touchMove', [(1, X + W * (.43 - .02 * k), Y + H * (.44 - .02 * k)), (2, X + W * (.55 + .02 * k), Y + H * (.55 + .02 * k))])
        touch('touchEnd', [(2, X + W * .75, Y + H * .75)])  # first finger still down
        touch('touchMove', [(2, X + W * .7, Y + H * .7)])   # leftover finger must not draw
        touch('touchEnd', [])
        page.wait_for_timeout(500)
        check(strokes() == 1, 'pinch to zoom adds nothing to the drawing')
        zoom = page.inner_text('#drawZoomLevel')
        check(zoom != '100%', f'pinch zoomed in ({zoom})')
        check(page.locator('#drawZoomReset:not(.hidden)').count() == 1, '"Whole picture" button appears when zoomed')
        page.screenshot(path=os.path.join(ROOT, 'tests', 'shots', '14-draw-zoomed.png'))

        # 3) drawing while zoomed lands in the zoomed-in area (small range in drawing units)
        touch('touchStart', [(1, X + W * .1, Y + H * .5)])
        for k in range(1, 9):
            touch('touchMove', [(1, X + W * (.1 + .1 * k), Y + H * .5)])
        touch('touchEnd', [])
        page.wait_for_timeout(500)
        last = page.evaluate("(()=>{const s=JSON.parse(localStorage.getItem('sw-draft')).strokes; const p=s[s.length-1][2]; const xs=p.filter((v,i)=>i%2==0); return Math.max(...xs)-Math.min(...xs)})()")
        check(strokes() == 2 and last < 600 * 0.8 / 1.5, f'zoomed-in line is drawn in finer detail (spans {last} of 600 units)')
        page.click('#drawZoomReset')
        check(page.inner_text('#drawZoomLevel') == '100%', 'Whole picture resets the zoom')

        # 5) a "ghost" finger (lift never reported) must not trap the pad in zoom mode
        page.evaluate("document.getElementById('drawCanvas').dispatchEvent(new PointerEvent('pointerdown',{pointerId:77,isPrimary:true,pointerType:'touch',clientX:%f,clientY:%f,bubbles:true}))" % (X + W*.3, Y + H*.3))
        page.wait_for_timeout(100)
        before = strokes()
        touch('touchStart', [(1, X + W * .2, Y + H * .7)])
        for k in range(1, 9):
            touch('touchMove', [(1, X + W * (.2 + .07 * k), Y + H * .7)])
        touch('touchEnd', [])
        page.wait_for_timeout(500)
        check(page.inner_text('#drawZoomLevel') == '100%', 'ghost finger does not cause zooming')
        check(strokes() == before + 1, 'after a ghost finger, one finger still draws normally')
        # pinch out from zoomed back to 100%
        touch('touchStart', [(1, X + W * .3, Y + H * .3), (2, X + W * .7, Y + H * .7)])
        for k in range(1, 9):
            touch('touchMove', [(1, X + W * (.3 + .02 * k), Y + H * (.3 + .02 * k)), (2, X + W * (.7 - .02 * k), Y + H * (.7 - .02 * k))])
        touch('touchEnd', [])
        page.click('#drawZoomIn'); page.click('#drawZoomIn')
        touch('touchStart', [(1, X + W * .4, Y + H * .4), (2, X + W * .6, Y + H * .6)])
        for k in range(1, 11):
            touch('touchMove', [(1, X + W * (.4 + .009 * k), Y + H * (.4 + .009 * k)), (2, X + W * (.6 - .009 * k), Y + H * (.6 - .009 * k))])
        touch('touchEnd', [])
        page.wait_for_timeout(300)
        check(page.inner_text('#drawZoomLevel') == '100%', f"pinching in zooms back out ({page.inner_text('#drawZoomLevel')})")

        # 4) no iPad copy/paste menu or text selection on the drawing area
        css = page.evaluate("(()=>{const c=getComputedStyle(document.getElementById('drawCanvas'));const w=getComputedStyle(document.getElementById('drawWrap'));return [c.webkitTouchCallout||c.getPropertyValue('-webkit-touch-callout'), c.userSelect||c.webkitUserSelect, w.userSelect||w.webkitUserSelect]})()")
        check(css[1] == 'none' and css[2] == 'none', f'text selection off in drawing area {css}')
        browser.close()
finally:
    srv.terminate()

print('\nTOUCH: ' + ('ALL PASSED' if not failures else f'{len(failures)} FAILED'))
sys.exit(1 if failures else 0)
