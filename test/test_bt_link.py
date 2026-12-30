#!/usr/bin/env python3
"""The app's line when bytes go missing on it (server/phone/bt_link.py): it carries on with the next real message."""
import gzip, http.server, os, random, socket, struct, sys, threading, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server', 'phone'))
import bt_link

class Hud(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        n = self.rfile.read(int(self.headers['Content-Length'])); self.send_response(200); self.send_header('Content-Length', len(n)); self.end_headers(); self.wfile.write(n)
    def log_message(self, *_): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Hud); threading.Thread(target=srv.serve_forever, daemon=True).start()

def ask(i, text): d = gzip.compress(b'POST /api/phone/gps\n' + text); return struct.pack('>IHH', i, 0, len(d)) + d
def ping(i): return struct.pack('>IHH', i, bt_link.PING, 0)
def answers(s, sec):
    s.settimeout(.2); b = b''; end = time.time() + sec; out = {}
    while time.time() < end:
        try: b += s.recv(65536)
        except TimeoutError: pass
        while len(b) >= 8 and len(b) >= 8 + struct.unpack('>IHH', b[:8])[2]:
            i, f, n = struct.unpack('>IHH', b[:8]); out[i] = (f, b[8:8 + n]); b = b[8 + n:]
    return out
def line():
    a, b = socket.socketpair(); said = []; return a, bt_link.Link(b.detach(), srv.server_port, None, said.append), said
def ok(c, what):
    print('  ok   ' if c else '  FAILED', what)
    if not c: sys.exit(1)

a, l, said = line(); a.sendall(b''.join(ask(i, b'hello %d' % i) for i in range(1, 6))); r = answers(a, 1)
ok(sorted(r) == [1, 2, 3, 4, 5] and gzip.decompress(r[3][1]) == b'hello 3' and l.lost == 0, 'a clean line: every message, nothing counted as lost')
m = ask(6, b'x' * 40); a.sendall(m[:20] + m[33:] + ask(7, b'seven') + ask(8, b'eight') + ping(9)); r = answers(a, 1)
ok(8 in r and gzip.decompress(r[8][1]) == b'eight' and r[9][0] == bt_link.PING and l.lost == 1 and 0 in r, 'a piece missing inside a message: the ones after it arrive, and the phone hears of it')
m = ask(10, b'ten'); a.sendall(m[5:] + ask(11, b'eleven')); r = answers(a, 1); ok(11 in r and not l.dead, 'a header cut in half')
big = os.urandom(9000); d = gzip.compress(b'POST /api/phone/gps\n' + big); a.sendall(struct.pack('>IHH', 12, bt_link.MORE, 8192) + d[:3000]); a.sendall(ask(13, b'thirteen')); r = answers(a, bt_link.SLOW + 2)
ok(13 in r and gzip.decompress(r[13][1]) == b'thirteen', 'a long message that never ends: given up after %d s, and what was behind it is still read' % bt_link.SLOW)
ok(said and 'lost a piece' in said[0] and len(said) == 1, 'in the report, at most once a minute'); l.close()
random.seed(3); a, l, said = line(); s = b''.join(ask(i, b'position %d' % i) + (ping(i) if i % 5 == 0 else b'') for i in range(1, 400)); out = b''; at = 0
while at < len(s): n = random.randrange(800, 3000); out += s[at:at + n]; at += n + random.randrange(1, 300)
threading.Thread(target=a.sendall, args=(out,), daemon=True).start(); r = answers(a, 4); good = sum(1 for i in range(1, 400) if i in r and r[i][0] == 200)
ok(good > 260 and not l.dead, 'a terrible line, 15 times over: %d of 399 got through, still connected' % good); l.close(); print('all passed')
