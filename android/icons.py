#!/usr/bin/env python3
"""Redraws android/res icons (needs playwright and a browser)."""
import base64, os, sys
from playwright.sync_api import sync_playwright
here = os.path.dirname(os.path.abspath(__file__))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=sys.argv[1] if len(sys.argv) > 1 else None); g = b.new_page(); g.goto('file://' + here + '/icons.html')
    f = base64.b64encode(open(here + '/../web/fonts/barlow-condensed-latin-700-normal.woff2', 'rb').read()).decode()
    g.add_style_tag(content="@font-face{font-family:'Barlow Condensed';font-weight:700;src:url(data:font/woff2;base64,%s)}" % f); g.evaluate("document.fonts.load('700 40px \"Barlow Condensed\"')")
    save = lambda path, n, bg, s: open(here + '/res/' + path, 'wb').write(base64.b64decode(g.evaluate('([n,b,s])=>draw(n,b,s)', [n, bg, s]).split(',')[1]))
    for n in 'map codriver engine timer grip night'.split(): save('drawable-nodpi/' + n + '.png', n, True, 256)
    for n in 'voice hear tab_pages tab_more tab_car'.split(): save('drawable-nodpi/' + n + '.png', n, False, 128)
    save('mipmap-xxhdpi/icon.png', 'codriver', True, 192)
