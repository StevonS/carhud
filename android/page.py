#!/usr/bin/env python3
"""The pages inside the app, each as one file with its style, fonts and scripts:  page.py FOLDER
home.html, drive.html and garage.html are the app's own; trips.html and live.html are the HUD's own pages (web/), so that they open without the Pi."""
import base64, os, re, sys
here = os.path.dirname(os.path.abspath(__file__)); web = os.path.join(here, '..', 'web'); out = sys.argv[1]
read = lambda f: open(f, encoding='utf-8').read()
css = lambda f: re.sub(r'url\(["\']?(/fonts/[^)"\']+)["\']?\)', lambda m: 'url(data:font/woff2;base64,%s)' % base64.b64encode(open(web + m.group(1), 'rb').read()).decode(), read(web + f))
os.makedirs(out, exist_ok=True)
t = read(here + '/home.html'); assert t.count('/*APP.CSS*/') == 1
open(out + '/home.html', 'w', encoding='utf-8').write(t.replace('/*APP.CSS*/', css('/css/app.css')))
t = read(here + '/drive.html'); assert t.count('/*APP.CSS*/') == 1
open(out + '/drive.html', 'w', encoding='utf-8').write(t.replace('/*APP.CSS*/', css('/css/app.css')))
t = read(here + '/garage.html'); assert t.count('/*APP.CSS*/') == 1 and t.count('<script src="garage.js"></script>') == 1
open(out + '/garage.html', 'w', encoding='utf-8').write(t.replace('/*APP.CSS*/', css('/css/app.css')).replace('<script src="garage.js"></script>', '<script>\n' + read(here + '/garage.js') + '</script>'))
for page in ('trips', 'live'):
  t = read(web + '/' + page + '.html')
  t = re.sub(r'<link rel="icon"[^>]*>\n', '', t)
  t = re.sub(r'<link rel="stylesheet" href="([^"]+)">', lambda m: '<style>\n' + css(m.group(1)) + '\n</style>', t)
  t = re.sub(r'<script src="([^"]+)"></script>', lambda m: '<script>\n' + read(web + m.group(1)).replace('</script', '<\\/script') + '\n</script>', t)
  assert not re.search(r'(src|href)="/', t), 'something in ' + page + '.html still comes from the Pi'
  open(out + '/' + page + '.html', 'w', encoding='utf-8').write(t)
