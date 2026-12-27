#!/usr/bin/env python3
"""android/home.html + web/css/app.css + its fonts -> one file for inside the app:  page.py OUT"""
import base64, os, re, sys
here = os.path.dirname(os.path.abspath(__file__)); web = os.path.join(here, '..', 'web')
css = open(web + '/css/app.css').read()
css = re.sub(r'url\((/fonts/[^)]+)\)', lambda m: 'url(data:font/woff2;base64,%s)' % base64.b64encode(open(web + m.group(1), 'rb').read()).decode(), css)
t = open(here + '/home.html').read(); assert t.count('/*APP.CSS*/') == 1
os.makedirs(os.path.dirname(os.path.abspath(sys.argv[1])), exist_ok=True)
open(sys.argv[1], 'w').write(t.replace('/*APP.CSS*/', css))
