#!/usr/bin/env python3
"""python3 test/test_wifi.py   system/carhud-wifi's watcher against a pretend Pi: stand-ins for nmcli, iw, systemctl
and so on share one small world, and `sleep` moves its clock, so half an hour takes seconds. Needs root (the script does)."""
import json, os, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, '..', 'system', 'carhud-wifi')
TOOLS = 'nmcli iw ip systemctl systemd-run journalctl rfkill dmesg sleep hostapd dnsmasq timeout curl'.split()


def tool(name, a):
    W = os.environ['WORLD']
    w = json.load(open(W))
    out, rc = '', 0
    s = ' '.join(a)

    def tick(n):
        for _ in range(int(n)):
            w['t'] += 1
            for at, ch in w['plan']:
                if at == w['t']:
                    w.update(ch)
            seen = w['home'] is not None
            if not seen and w['on'] == 'home':
                w['on'] = None
            if w['managed'] and w['on'] is None and seen and not w['refuse'] and not w['lazy'] and w['t'] % 5 == 0:
                w['on'] = 'home'
            hci = os.environ['CARHUD_BTSYS'] + '/hci0:11'
            if w['bt'] and not os.path.exists(hci):
                os.makedirs(hci)
            elif not w['bt'] and os.path.exists(hci):
                os.rmdir(hci)
            w['line'].append('home' if w['on'] == 'home' else 'ap' if w['hostapd'] else '-' if w['managed'] or w['up'] else 'quiet')
        open(w['uptime'], 'w').write('%d.00 0\n' % w['t'])
    if name == 'sleep':
        if a[0] == 'infinity':
            rc = 9
        else:
            tick(float(a[0]))
        if w['t'] >= w['end']:
            json.dump(w, open(W, 'w'))
            os.kill(int(open(W + '.pid').read()), 9)
    elif name == 'curl':
        out = '' if w['deaf'] else '{"app":%s,"moving":%s}' % (str(w['app']).lower(), str(w['moving']).lower())
    elif name == 'ip':
        if 'link set' in s:
            w['up'] = a[-1] == 'up'
    elif name == 'timeout':
        os.execvp(a[1], a[1:])
    elif name == 'nmcli':
        if 'DEVICE,TYPE' in s:
            out = 'lo:loopback\nwlan0:wifi\n' if w['t'] >= w['wlan'] else 'lo:loopback\n'
        elif 'NAME,TYPE,STATE' in s:
            out = 'lo:loopback:activated\n' + ('Home: 5G:802-11-wireless:activated\n' if w['on'] == 'home' else '')
        elif 'UUID,TYPE' in s:
            out = 'u-ap:802-11-wireless\nu-home:802-11-wireless\nu-eth:802-3-ethernet\n'
        elif '-f NAME connection show' in s:
            out = 'carhud-ap\nHome: 5G\n'
        elif 'connection.id' in s:
            out = 'carhud-ap\nno\nap\nno\nCarHUD\n' if a[-1] == 'u-ap' else 'Home: 5G\nyes\ninfrastructure\n%s\nBob\'s caf\u00e9\n' % ('yes' if w['hidden'] else 'no')
        elif 'managed no' in s:
            w['managed'] = False
            w['on'] = None
        elif 'managed yes' in s:
            w['managed'] = True
        elif 'connection up' in s or 'device connect' in s:
            if w['home'] is not None and w['managed'] and not w['refuse'] and not w['hostapd']:
                w['on'] = 'home'
            else:
                tick(10)
                rc = 4
    elif name == 'iw':
        if a[:2] == ['reg', 'get']:
            out = 'global\ncountry %s: DFS-UNSET\n' % w['reg']
        elif a[:2] == ['reg', 'set']:
            w['reg'] = a[2]
        elif 'scan' in a:
            w['scans'] += 1
            tick(2)
            if not w['up'] or w['hostapd'] and w['noscan']:
                rc = 240
            else:
                name_ = '' if w['hidden'] and "Bob's caf\u00e9" not in a else "Bob's caf\\xc3\\xa9"
                out = 'BSS aa\n\tsignal: -50.00 dBm\n\tSSID: Neighbour\n' + ('BSS bb\n\tsignal: %d.00 dBm\n\tSSID: %s\n' % (w['home'], name_) if w['home'] is not None else '')
        elif 'station' in a:
            out = 'Station cc\n' * w['guests'] if w['hostapd'] else ''
        elif 'info' in a:
            out = 'type %s\n' % ('AP' if w['hostapd'] else 'managed')
    elif name == 'systemd-run':
        if 'carhud-hostapd' in s:
            conf = open([x for x in a if x.endswith('.conf')][0]).read()
            w['conf'] = conf
            if w['broken'] > 0:
                w['broken'] -= 1
            else:
                w['hostapd'] = True
        elif 'carhud-dhcp' in s:
            w['dhcp'] = True
    elif name == 'systemctl':
        if a[0] == 'stop' and 'carhud-hostapd' in a:
            w['hostapd'] = w['dhcp'] = False
        elif a[0] == 'is-active':
            rc = 0 if w.get({'carhud-hostapd': 'hostapd', 'carhud-dhcp': 'dhcp'}.get(a[-1], ''), False) else 3
    elif name == 'journalctl':
        out = 'wlan0: AP-ENABLED\n' if w['hostapd'] else 'driver says no\n'
    json.dump(w, open(W, 'w'))
    sys.stdout.write(out)
    sys.stdout.flush()
    os._exit(rc)


def run(end, plan=(), conf='', cmd='watch', manual=False, **kw):
    d = tempfile.mkdtemp()
    for t in TOOLS:
        p = os.path.join(d, t)
        open(p, 'w').write('#!/bin/sh\nexec %s %s --tool %s "$@"\n' % (sys.executable, os.path.abspath(__file__), t))
        os.chmod(p, 0o755)
    w = dict(t=0, end=end, plan=list(plan), home=None, on=None, managed=True, hostapd=False, dhcp=False, reg='CA', guests=0, scans=0, noscan=False, hidden=False, refuse=False, lazy=False,
             broken=0, wlan=0, bt=False, app=False, moving=False, deaf=False, up=True, line=[], uptime=d + '/uptime', conf='')
    w.update(kw)
    json.dump(w, open(d + '/world', 'w'))
    open(d + '/uptime', 'w').write('0.00 0\n')
    open(d + '/conf', 'w').write('PHONE_AP=auto\nPHONE_AP_SSID=CarHUD\nPHONE_AP_PASSWORD=abcdefgh23\n' + conf)
    os.makedirs(d + '/run')
    os.makedirs(d + '/bt')
    if manual:
        open(d + '/run/manual', 'w').close()
    env = dict(os.environ, PATH=d + ':' + os.environ['PATH'], WORLD=d + '/world', CARHUD_CONF=d + '/conf', CARHUD_RUN=d + '/run', CARHUD_STATE=d + '/state', CARHUD_WIFI_LOG=d + '/log', CARHUD_UPTIME=d + '/uptime', CARHUD_BTSYS=d + '/bt')
    p = subprocess.Popen(['bash', '-c', 'echo $$ > "$WORLD.pid"; exec bash "%s" %s' % (SCRIPT, cmd)], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    err = p.communicate(timeout=200)[1].decode()
    w = json.load(open(d + '/world'))
    w['log'] = open(d + '/log').read()
    w['err'] = err
    shutil.rmtree(d)
    return w


def ok(name, cond, w):
    if not cond:
        spans = []
        for i, x in enumerate(w['line']):
            if not spans or spans[-1][0] != x:
                spans.append([x, i, i])
            spans[-1][2] = i
        print('FAILED ' + name, spans, w['log'], w['err'], sep='\n')
        sys.exit(1)
    print('ok  ' + name)


def first(w, what, after=0):
    return next((i for i in range(after, len(w['line'])) if w['line'][i] == what), 10 ** 6)


if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[1] == '--tool':
        tool(sys.argv[2], sys.argv[3:])
    w = run(300, home=-50)
    ok('at home: joins it, no hotspot', 'ap' not in w['line'] and w['line'][-1] == 'home' and w['scans'] == 0, w)
    w = run(200)
    ok('in the car: the hotspot is on within 75 seconds and stays', first(w, 'ap') < 75 and all(x == 'ap' for x in w['line'][80:]) and 'wpa_passphrase=abcdefgh23' in w['conf'], w)
    ok('  and looks for home about once a minute meanwhile', 1 <= w['scans'] <= 3, w)
    w = run(900, [(120, {'home': None}), (600, {'home': -55})], home=-60)
    ok('leaves the driveway: hotspot; comes home: back on home Wi-Fi within 90 seconds', first(w, 'ap', 120) < 200 and first(w, 'home', 600) < 690 and w['line'][-1] == 'home', w)
    w = run(700, [(300, {'home': -45})], hidden=True)
    ok('a hidden home network is found too', first(w, 'home', 300) < 400, w)
    w = run(1500, [(700, {'home': -45})], noscan=True)
    ok('a chip that can\'t look while it is a hotspot: stops it for a moment every 5 minutes', first(w, 'home', 700) < 1100 and w['line'][:700].count('ap') > 520, w)
    w = run(900, noscan=True, guests=1)
    ok('  but not while somebody uses it', all(x == 'ap' for x in w['line'][80:]), w)
    w = run(900, [(200, {'home': -45, 'guests': 1})])
    ok('somebody on the hotspot when home shows up: gets 5 minutes', 480 < first(w, 'home', 200) < 640, w)
    w = run(600, [(200, {'home': -88})])
    ok('home too weak to use: stays on the hotspot', all(x == 'ap' for x in w['line'][80:]), w)
    w = run(900, [(200, {'home': -45, 'refuse': True})])
    ok('home there but it won\'t let us in: hotspot back on, tries again later', w['line'][-1] == 'ap' and w['line'][200:].count('ap') > 400 and "couldn't join" in w['log'], w)
    w = run(1500, [(100, {'bt': True})], noscan=True)
    ok('a phone on Bluetooth: the hotspot is never restarted to look for home', all(x == 'ap' for x in w['line'][80:]) and w['scans'] <= 3, w)
    w = run(1500, [(100, {'bt': True}), (900, {'home': -45})])
    ok('  and home is still found, within 10 minutes', 900 < first(w, 'home', 900) < 1500, w)
    w = run(1500, [(100, {'bt': True}), (600, {'home': -45, 'bt': False})], noscan=True)
    ok('  soon after the phone has gone: as before', first(w, 'home', 600) < 1000, w)
    w = run(900, bt=True, broken=99)
    ok('  a hotspot that keeps failing: two tries, then not at Bluetooth\'s cost', w['log'].count('hotspot FAILED') == 2, w)
    on, off = {'bt': True, 'app': True, 'moving': True}, {'bt': False, 'app': False}
    w = run(1500, [(200, on)])
    ok('the app is on Bluetooth: Wi-Fi goes quiet, and looks for nothing while driving', first(w, 'quiet', 200) < 250 and set(w['line'][260:]) == {'quiet'} and w['log'].count('rests') == 1, w)
    w = run(600, [(10, on)])
    ok('  connected before the hotspot was needed: it never starts', 'ap' not in w['line'] and w['line'][-1] == 'quiet', w)
    w = run(1200, [(10, on), (600, off)])
    ok('  the app is gone: the hotspot is back in about 2 minutes', 700 < first(w, 'ap', 600) < 760 and w['line'][-1] == 'ap', w)
    w = run(1200, [(10, on), (600, off), (660, on)])
    ok('  gone for a minute: stays quiet, nothing gets in the way of reconnecting', set(w['line'][100:]) == {'quiet'}, w)
    w = run(1500, [(10, on), (600, {'home': -45}), (900, {'moving': False})])
    ok('  home, driving: not looked for; parked: joined within 5 minutes', set(w['line'][100:900]) == {'quiet'} and first(w, 'home', 900) < 1250 and w['line'][-1] == 'home', w)
    w = run(600, [(100, on)], home=-45)
    ok('  on home Wi-Fi: left alone', set(w['line'][20:]) == {'home'}, w)
    w = run(900, [(200, dict(on, guests=1)), (600, {'guests': 0})])
    ok('  somebody is on the hotspot: not until they leave', set(w['line'][200:600]) == {'ap'} and w['line'][-1] == 'quiet', w)
    w = run(900, [(200, on), (400, {'deaf': True}), (500, {'deaf': False})])
    ok('  the HUD restarts: nothing changes', set(w['line'][260:]) == {'quiet'}, w)
    w = run(1200, [(200, on), (400, {'deaf': True})])
    ok('  the HUD never answers again: Wi-Fi is back, so there is a way in', 650 < first(w, 'ap', 400) < 780, w)
    w = run(700, [(200, on)], conf='PHONE_AP_REST=0\n')
    ok('  PHONE_AP_REST=0: the hotspot stays', set(w['line'][200:]) == {'ap'}, w)
    w = run(700, [(200, on)], conf='PHONE_AP=on\n')
    ok('  PHONE_AP=on: too', set(w['line'][200:]) == {'ap'}, w)
    w = run(700, broken=2)
    ok('the hotspot fails twice: keeps trying until it works', w['line'][-1] == 'ap' and first(w, 'ap') < 400 and 'trying again' in w['log'], w)
    w = run(400, [(200, {'hostapd': False})])
    ok('the hotspot dies: started again', w['line'][-1] == 'ap' and 'the hotspot stopped' in w['log'], w)
    w = run(300, reg='00')
    ok('no Wi-Fi country set: goes by the setting or the time zone', (w['line'][-1] == 'ap' and 'country_code=' in w['conf']) if os.path.exists('/usr/share/zoneinfo/zone.tab') and '/' in os.path.realpath('/etc/localtime').split('zoneinfo/')[-1] and 'Etc' not in os.path.realpath('/etc/localtime') else True, w)
    w = run(300, reg='00', conf='PHONE_AP_COUNTRY=CA\n')
    ok('  PHONE_AP_COUNTRY', w['line'][-1] == 'ap' and 'country_code=CA' in w['conf'], w)
    w = run(300, wlan=90)
    ok('the Wi-Fi shows up late at boot: waits for it', w['line'][-1] == 'ap', w)
    w = run(300, home=-50, conf='PHONE_AP=on\n')
    ok('PHONE_AP=on: always the hotspot', w['line'][-1] == 'ap' and first(w, 'ap') < 40, w)
    w = run(300, conf='PHONE_AP=off\n')
    ok('PHONE_AP=off: never', 'ap' not in w['line'], w)
    w = run(400, manual=True)
    ok('a hotspot of your own: left alone', 'ap' not in w['line'], w)
    print('all passed')
