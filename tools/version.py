"""Stamp content-hash versions onto asset URLs (?v=...) so Chromebooks/viewboards don't use stale cached files.
Run before every commit:  python3 tools/version.py"""
import hashlib, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def h(path):
    with open(path, 'rb') as f:
        return hashlib.sha1(f.read()).hexdigest()[:8]
for page in ['index.html', 'wall.html', 'admin.html', 'beta/wall.html']:
    p = os.path.join(ROOT, page)
    if not os.path.exists(p):
        continue
    base = os.path.dirname(p)
    s = open(p, encoding='utf-8').read()
    def stamp(m):
        target = os.path.normpath(os.path.join(base, m.group(2)))
        return f'{m.group(1)}?v={h(target)}"' if os.path.exists(target) else m.group(0)
    s2 = re.sub(r'((?:src|href)="([^"?:]+\.(?:js|css)))\?v=[^"]*"', stamp, s)
    if s2 != s:
        open(p, 'w', encoding='utf-8').write(s2)
        print('versioned', page)
