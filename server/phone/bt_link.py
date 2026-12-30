#!/usr/bin/env python3
"""The Android app's line to the HUD over Bluetooth, so the phone's Wi-Fi stays free for wireless Android Auto.

BlueZ hands over an open connection from a paired phone; this passes its requests to the HUD's own server and the
answers back. Only the HUD's own commands get through (ALLOWED): nothing that touches the Pi's system.

Frames, both ways: id (4 bytes), flags (2), length (2), then up to 8192 bytes. Flag 0x8000: more of this message
follows. Splitting lets a position slip in between the pieces of a map download. From the phone, the pieces joined and
unzipped are "METHOD /path\\nbody". To the phone the low flag bits are the HTTP status and the pieces unzip to the
answer; status 1 is one co-driver call (as it is, not zipped) on a line that stays open.

Bluetooth promises that nothing gets lost, but the line between a Pi 3 and its own Bluetooth chip breaks that promise: now
and then a piece is missing. The next header is then nonsense. Both ends notice (good(): only a few flags exist, a length
is never over 8192, ids count up) and look for the next real header, instead of waiting for data that never comes.

Flag 0x0800 is a sign of life, sent straight back. Flags 0x4000 / 0x2000 / 0x1000 open, fill and close a plain connection to the HUD's web server, for the phone page
inside the app. These come from 127.0.0.2, so the server treats them like any phone on the Wi-Fi, not like the Pi itself.

An OPEN that says "shell COLSxROWS" is a terminal (class Shell); "size COLSxROWS" follows when the phone is turned.

The other way round, for updates: a program on the Pi can reach the internet through the phone. PROXY is an ordinary web
proxy on the Pi itself that takes connections to INTERNET only (the phone checks that too). Those have the top bit of the
id set; the phone answers OPEN with OPEN once it's connected, or with CLOSE. They're https from end to end: the phone
carries the bytes and can't change them.

    python3 bt_link.py --tcp 9000 --port 8078      the same over TCP, for tests
"""
import fcntl
import getpass
import gzip
import http.client
import os
import pty
import queue
import re
import select
import signal
import socket
import struct
import subprocess
import sys
import termios
import threading
import time
import zlib

UUID = '7a1d5c0e-52a1-4c55-9b0e-6d1f5e0ca411'
CHANNEL = 22
MORE, OPEN, DATA, CLOSE, PING = 0x8000, 0x4000, 0x2000, 0x1000, 0x0800
QUIET = 30      # seconds without a sign of life from an app that sends them
SLOW = 6        # seconds a single frame may take to arrive: longer, and its length was nonsense or its end got lost
STUCK = 20      # seconds a write may wait
PIECE = 8192
PROXY = 8079
INTERNET = ('github.com:443',)
LIMIT = 20_000_000
SHELL = os.environ.get('CARHUD_PHONE_SHELL', '1') == '1'
SSH = ['ssh', '-tt', '-o', 'LogLevel=ERROR', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null', '-o', 'PubkeyAuthentication=no',
       '-l', getpass.getuser(), '127.0.0.1']
ALLOWED = re.compile(r'^(GET|POST) /api/(hud|rally(/page|/timer/reset|/say|/calls)?(\?ulaw=1)?|setting|live|trips/report|trips(/(get|csv|gpx|care|rename|delete|end|baseline|clock))?(\?[\w=&.-]*)?|drive|phone/(gps|track|roads|gmaps|report|update))$')
RECORD = '''<?xml version="1.0" encoding="UTF-8" ?>
<record>
  <attribute id="0x0001"><sequence><uuid value="%s"/></sequence></attribute>
  <attribute id="0x0004"><sequence><sequence><uuid value="0x0100"/></sequence><sequence><uuid value="0x0003"/><uint8 value="0x%02x"/></sequence></sequence></attribute>
  <attribute id="0x0005"><sequence><uuid value="0x1002"/></sequence></attribute>
  <attribute id="0x0100"><text value="RallyHUD"/></attribute>
</record>''' % (UUID, CHANNEL)


def unzip(b):
    d = zlib.decompressobj(31)
    out = d.decompress(b, LIMIT)
    if d.unconsumed_tail:
        raise ValueError('too big')
    return out


class Turn:
    """a lock that's fair: first come, first served, so a sign of life gets in between the pieces of a trip"""
    def __init__(self):
        self.guard = threading.Lock()
        self.line = []
        self.taken = False

    def __enter__(self):
        with self.guard:
            if not self.taken and not self.line:
                self.taken = True
                return
            me = threading.Event()
            self.line.append(me)
        me.wait()

    def __exit__(self, *_):
        with self.guard:
            if self.line:
                self.line.pop(0).set()          # stays taken: it's theirs now
            else:
                self.taken = False


class Link:
    def __init__(self, fd, port, closed=None, note=None):
        self.fd, self.port, self.closed, self.note = fd, port, closed, note
        os.set_blocking(fd, True)
        try:                    # a write to a phone that vanished must not hang for good
            s = socket.socket(fileno=os.dup(fd))
            s.setsockopt(socket.SOL_SOCKET, socket.SO_SNDTIMEO, struct.pack('ll', STUCK, 0))
            s.close()
        except OSError:
            pass
        self.lock = Turn()
        self.ending = threading.Lock()
        self.dead = False
        self.why = ''
        self.since = self.heard = time.monotonic()
        self.pinged = False
        self.buf = bytearray()
        self.top = 0            # the highest id the phone has used
        self.lost = 0           # how often a piece went missing
        self.told = 0
        self.streams = []
        self.pipes = {}
        self.shells = {}        # id -> Shell
        self.outs = 0
        threading.Thread(target=self.read, daemon=True).start()
        threading.Thread(target=self.watch, daemon=True).start()

    def watch(self):
        while not self.dead:
            time.sleep(2)
            if self.pinged and time.monotonic() - self.heard > QUIET:
                self.close('no sign of life for %d s' % QUIET)

    def close(self, why=''):
        # not under the lock: a send stuck on a dead line holds that, and only the shutdown below frees it
        with self.ending:
            if self.dead:
                return
            self.dead = True
            self.why = why
        for c in list(self.streams):
            try:
                c.sock and c.sock.shutdown(2)
            except OSError:
                pass
        for q in list(self.pipes.values()):
            q.put(None)
        for x in list(self.shells.values()):
            x.close()
        try:
            s = socket.socket(fileno=self.fd)
            try:
                s.shutdown(2)
            except OSError:
                pass
            # the number can be given back once nobody is writing any more. Not waited for here: this can run on the
            # helper's main loop, and as long as that stands still no phone gets in
            threading.Thread(target=self.give_back, args=(s,), daemon=True).start()
        except OSError:
            pass
        if self.closed:
            self.closed()

    def give_back(self, s):
        with self.lock:
            s.close()

    def more(self, wait):
        """what's there, within `wait` seconds; False if nothing came"""
        if not select.select([self.fd], [], [], wait)[0]:
            return False
        x = os.read(self.fd, 65536)
        if not x:
            raise EOFError
        self.buf += x
        return True

    def good(self, at=0):
        """a real header at this place in what arrived: (id, flags, length) or None"""
        rid, flags, n = struct.unpack_from('>IHH', self.buf, at)
        if n > PIECE or flags not in (0, MORE, OPEN, DATA, CLOSE, PING) or flags in (PING, CLOSE) and n:
            return None
        if rid & 0x80000000:
            return (rid, flags, n) if 0 < rid & 0x7fffffff <= self.outs and flags in (OPEN, DATA, CLOSE) else None      # also one that just ended here
        return (rid, flags, n) if 0 < rid <= self.top + 500 else None

    def frame(self):
        """the next frame, over any gap. Returns (id, flags, data, skipped): skipped says that something went missing before it"""
        skipped = False
        while True:
            while len(self.buf) < 8:
                self.more(60)
            h = self.good()
            if h:
                end, late = 8 + h[2], time.monotonic() + SLOW
                while len(self.buf) < end and time.monotonic() < late:
                    self.more(max(0.05, late - time.monotonic()))
                if len(self.buf) >= end:
                    data = bytes(self.buf[8:end])
                    del self.buf[:end]
                    if not h[0] & 0x80000000:
                        self.top = max(self.top, h[0])
                    return h[0], h[1], data, skipped
            skipped = True
            at = next((k for k in range(1, len(self.buf) - 7) if self.good(k)), None)
            del self.buf[:at if at else max(1, len(self.buf) - 7)]

    def gap(self):
        """something went missing: nobody knows whose, so what's half done starts again"""
        self.lost += 1
        if self.note and time.monotonic() - self.told > 60:
            self.told = time.monotonic()
            self.note('the line lost a piece of data (%d so far); carried on' % self.lost)
        for rid, q in list(self.pipes.items()):
            if rid not in self.shells:
                q.put(None)
        try:                    # id 0: the phone needn't wait for answers to what got lost
            self.send(0, 3, b'')
        except OSError:
            pass

    def send(self, rid, status, data):
        at = 0
        while True:
            piece = data[at:at + PIECE]
            at += PIECE
            more = at < len(data)
            frame = struct.pack('>IHH', rid, status | (MORE if more else 0), len(piece)) + piece
            with self.lock:
                if self.dead:
                    raise OSError('closed')
                try:
                    while frame:
                        frame = frame[os.write(self.fd, frame):]
                except OSError as e:        # half a frame may be out: this line is no good any more
                    threading.Thread(target=self.close, args=("couldn't send: %s" % ('stuck for %d s' % STUCK if isinstance(e, BlockingIOError) else e),), daemon=True).start()
                    raise
            if not more:
                return

    def read(self):
        parts = {}
        try:
            while True:
                rid, flags, data, skipped = self.frame()
                if skipped:
                    parts.clear()
                    self.gap()
                self.heard = time.monotonic()
                if flags & PING:
                    self.pinged = True
                    self.send(rid, PING, b'')
                    continue
                if flags & (OPEN | DATA | CLOSE):
                    self.pipe(rid, flags, data)
                    continue
                buf = parts.setdefault(rid, bytearray())
                buf += data
                if len(buf) > LIMIT or len(parts) > 50:
                    raise ValueError('too much')
                if not flags & MORE:
                    del parts[rid]
                    threading.Thread(target=self.answer, args=(rid, bytes(buf)), daemon=True).start()
        except EOFError:
            why = 'the phone ended it'
        except (OSError, ValueError, struct.error) as e:
            why = str(e)
        self.close(why)

    # ---------- the phone page's connections ----------
    def pipe(self, rid, flags, data):
        if flags & OPEN:
            if rid & 0x80000000:            # our own, and the phone got through
                if rid in self.pipes:
                    self.pipes[rid].put(b'')
                return None
            if data:
                return self.shell(rid, data)
            if len(self.pipes) >= 40:
                return self.send(rid, CLOSE, b'')
            q = self.pipes[rid] = queue.Queue()
            threading.Thread(target=self.carry, args=(rid, q), daemon=True).start()
        elif rid in self.pipes:
            self.pipes[rid].put(data if flags & DATA else None)

    def carry(self, rid, q):
        s = None
        talking = False
        try:
            # a small buffer, so the server soon notices that Bluetooth can't keep up and skips what's out of date
            s = socket.socket()
            s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 16384)
            s.settimeout(5)
            s.bind(('127.0.0.2', 0))
            s.connect(('127.0.0.1', self.port))
            s.settimeout(None)
            talking = True
            threading.Thread(target=self.back, args=(rid, s, q), daemon=True).start()
            while True:
                b = q.get()
                if b is None:
                    break
                s.sendall(b)
        except OSError:
            pass
        self.pipes.pop(rid, None)
        if not talking:         # the HUD's server is restarting: say so, or the page waits for good
            try:
                self.send(rid, CLOSE, b'')
            except OSError:
                pass
        try:
            if s:
                s.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        if s:
            s.close()

    def back(self, rid, s, q):
        try:
            while True:
                b = s.recv(PIECE)
                if not b:
                    break
                self.send(rid, DATA, b)
            self.send(rid, CLOSE, b'')
        except OSError:
            pass
        q.put(None)

    # ---------- a terminal for the app's Debug page ----------
    def shell(self, rid, data):
        m = re.match(rb'(shell|size) (\d{1,3})x(\d{1,3})$', data)
        if not m:
            return None
        size = int(m.group(2)), int(m.group(3))
        if rid in self.shells:
            return self.shells[rid].size(*size)
        if m.group(1) == b'size':           # of one that just ended
            return None
        if not SHELL or len(self.shells) >= 3:
            self.send(rid, DATA, b'The terminal is switched off on the Pi (PHONE_SHELL=0).\r\n' if not SHELL else b'Three terminals are open already.\r\n')
            return self.send(rid, CLOSE, b'')
        try:
            x = self.shells[rid] = Shell(self, rid, size)
        except OSError as e:
            self.send(rid, DATA, ('It can\'t start: %s\r\n' % e).encode())
            return self.send(rid, CLOSE, b'')
        self.pipes[rid] = x
        return None

    # ---------- the Pi's way out, through the phone ----------
    def out(self, s, where):
        """joins a connection on the Pi to `where` on the internet; false if the phone can't"""
        with self.ending:
            if self.dead:
                return False
            self.outs += 1
            rid = 0x80000000 | self.outs
            q = self.pipes[rid] = queue.Queue()
        try:
            self.send(rid, OPEN, where.encode())
            if q.get(timeout=25) != b'':
                return False
            s.sendall(b'HTTP/1.1 200 OK\r\n\r\n')
            threading.Thread(target=self.back, args=(rid, s, q), daemon=True).start()
            while True:
                b = q.get()
                if b is None:
                    return True
                s.sendall(b)
        except (OSError, queue.Empty):
            return False
        finally:
            self.pipes.pop(rid, None)

    def answer(self, rid, packed):
        c = None
        try:
            head, _, body = unzip(packed).partition(b'\n')
            head = head.decode('ascii', 'replace')
            if not ALLOWED.match(head):
                return self.send(rid, 403, gzip.compress(b'{}'))
            method, path = head.split(' ', 1)
            c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=20)
            c.request(method, path, body or None, {'Content-Type': 'application/json'})
            if path.startswith('/api/rally/calls'):
                self.streams.append(c)
                r = c.getresponse()
                while r.status == 200:
                    h = self.whole(r, 12)
                    self.send(rid, 1, h + self.whole(r, struct.unpack('>III', h)[2]))
                return self.send(rid, r.status, gzip.compress(b'{}'))
            r = c.getresponse()
            self.send(rid, r.status, gzip.compress(r.read(), 1))
        except (OSError, ValueError, EOFError, zlib.error, http.client.HTTPException):
            try:
                self.send(rid, 502, gzip.compress(b'{}'))
            except OSError:
                pass
        finally:
            if c:
                if c in self.streams:
                    self.streams.remove(c)
                c.close()

    @staticmethod
    def whole(r, n):
        b = r.read(n) if n else b''
        if len(b) < n:
            raise EOFError
        return b


class Shell:
    """A terminal: an ordinary ssh login from the Pi to itself, so it's the Pi's ssh server that asks for the password and decides.
    Only a paired phone gets this far; the web server and the Wi-Fi have no way in here."""
    def __init__(self, link, rid, size):
        self.link, self.rid, self.over = link, rid, False
        self.fd, tty = pty.openpty()
        self.size(*size)
        try:
            self.p = subprocess.Popen(['setsid', '-c'] + SSH, stdin=tty, stdout=tty, stderr=tty, close_fds=True, env=dict(os.environ, TERM='xterm-256color'))
        except OSError:
            os.close(self.fd)
            raise
        finally:
            os.close(tty)
        if link.note:
            link.note('a terminal was opened on the phone')
        threading.Thread(target=self.read, daemon=True).start()

    def size(self, cols, rows):
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack('HHHH', max(2, rows), max(2, cols), 0, 0))
        if hasattr(self, 'p') and self.p.poll() is None:
            self.p.send_signal(signal.SIGWINCH)

    def put(self, data):
        """what's typed; None: the phone closed it"""
        if data is None:
            return self.close()
        try:
            os.write(self.fd, data)
        except OSError:
            pass

    def close(self):
        if not self.over:
            self.over = True
            self.p.terminate()

    def read(self):
        try:
            while True:
                b = os.read(self.fd, 2048)
                if not b:
                    break
                self.link.send(self.rid, DATA, b)
                time.sleep(len(b) / 30000)          # a long listing mustn't push the positions aside
        except OSError:                             # its last program ended, or the line did
            pass
        self.close()
        self.p.wait()
        os.close(self.fd)
        self.link.shells.pop(self.rid, None)
        self.link.pipes.pop(self.rid, None)
        try:
            self.link.send(self.rid, CLOSE, b'')
        except OSError:
            pass


class Proxy:
    """link: gives the Link to use, or None"""
    def __init__(self, link, port=PROXY):
        self.link = link
        self.srv = socket.create_server(('127.0.0.1', port))
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            s, _ = self.srv.accept()
            threading.Thread(target=self.visit, args=(s,), daemon=True).start()

    def visit(self, s):
        try:
            s.settimeout(10)
            head = b''
            while b'\r\n\r\n' not in head and len(head) < 8000:
                b = s.recv(2000)
                if not b:
                    return
                head += b
            m = re.match(rb'CONNECT ([\w.-]+:\d+) HTTP/1', head)
            s.settimeout(None)
            link = self.link()
            if not m or m.group(1).decode() not in INTERNET:
                s.sendall(b'HTTP/1.1 403 Not here\r\n\r\n')
            elif not link or not link.out(s, m.group(1).decode()):
                s.sendall(b'HTTP/1.1 502 No phone\r\n\r\n')
        except OSError:
            pass
        finally:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            s.close()


if __name__ == '__main__':
    a = sys.argv
    last = []
    if '--proxy' in a:
        Proxy(lambda: last[0] if last and not last[0].dead else None, int(a[a.index('--proxy') + 1]))
    srv = socket.create_server(('127.0.0.1', int(a[a.index('--tcp') + 1])))
    while True:
        s, _ = srv.accept()
        last[:] = [Link(s.detach(), int(a[a.index('--port') + 1]))]
