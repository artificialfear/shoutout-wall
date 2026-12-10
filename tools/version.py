"""Stamp content-hash versions onto asset URLs (?v=...) so Chromebooks/viewboards don't use stale cached files.
Run before every commit:  python3 tools/version.py"""
import hashlib, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def h(rel):
    with open(os.path.join(ROOT, rel), 'rb') as f:
        return hashlib.sha1(f.read()).hexdigest()[:8]
for page in ['index.html', 'wall.html', 'admin.html']:
    p = os.path.join(ROOT, page)
    s = open(p, encoding='utf-8').read()
    s2 = re.sub(r'((?:src|href)="((?:assets/|config)[^"?]+))\?v=[^"]*"', lambda m: f'{m.group(1)}?v={h(m.group(2))}"', s)
    if s2 != s:
        open(p, 'w', encoding='utf-8').write(s2)
        print('versioned', page)
