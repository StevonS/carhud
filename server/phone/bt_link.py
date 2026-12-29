#!/usr/bin/env python3
"""The Android app's line to the HUD over Bluetooth, so the phone's Wi-Fi stays free for wireless Android Auto.

BlueZ hands over an open connection from a paired phone; this passes its requests to the HUD's own server and the
answers back. Only the HUD's own commands get through (ALLOWED): nothing that touches the Pi's system.

Frames, both ways: id (4 bytes), flags (2), length (2), then up to 8192 bytes. Flag 0x8000: more of this message
follows. Splitting lets a position slip in between the pieces of a map download. From the phone, the pieces joined and
unzipped are "METHOD /path\\nbody". To the phone the low flag bits are the HTTP status and the pieces unzip to the
answer; status 1 is one co-driver call (as it is, not zipped) on a line that stays open.

Flag 0x0800 is a sign of life, sent straight back. Flags 0x4000 / 0x2000 / 0x1000 open, fill and close a plain connection to the HUD's web server, for the phone page
inside the app. These come from 127.0.0.2, so the server treats them like any phone on the Wi-Fi, not like the Pi itself.

    python3 bt_link.py --tcp 9000 --port 8078      the same over TCP, for tests
"""
import gzip
import http.client
import os
import queue
import re
import socket
import struct
import sys
import threading
import time
import zlib

UUID = '7a1d5c0e-52a1-4c55-9b0e-6d1f5e0ca411'
CHANNEL = 22
MORE, OPEN, DATA, CLOSE, PING = 0x8000, 0x4000, 0x2000, 0x1000, 0x0800
QUIET = 30      # seconds without a sign of life from an app that sends them
STUCK = 20      # seconds a write may wait
PIECE = 8192
LIMIT = 20_000_000
ALLOWED = re.compile(r'^(GET|POST) /api/(rally(/page|/timer/reset|/say|/calls)?(\?ulaw=1)?|setting|live|trips/report|trips(/(get|csv|gpx|care|rename|delete|end|baseline|clock))?(\?[\w=&.-]*)?|phone/(gps|roads|gmaps|report))$')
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


class Link:
    def __init__(self, fd, port, closed=None):
        self.fd, self.port, self.closed = fd, port, closed
        os.set_blocking(fd, True)
        try:                    # a write to a phone that vanished must not hang for good
            s = socket.socket(fileno=os.dup(fd))
            s.setsockopt(socket.SOL_SOCKET, socket.SO_SNDTIMEO, struct.pack('ll', STUCK, 0))
            s.close()
        except OSError:
            pass
        self.lock = threading.Lock()
        self.ending = threading.Lock()
        self.dead = False
        self.why = ''
        self.since = self.heard = time.monotonic()
        self.pinged = False
        self.streams = []
        self.pipes = {}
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

    def exactly(self, n):
        b = b''
        while len(b) < n:
            x = os.read(self.fd, n - len(b))
            if not x:
                raise EOFError
            b += x
            self.heard = time.monotonic()
        return b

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
                rid, flags, n = struct.unpack('>IHH', self.exactly(8))
                if flags & PING:
                    self.pinged = True
                    self.exactly(n)
                    self.send(rid, PING, b'')
                    continue
                if flags & (OPEN | DATA | CLOSE):
                    self.pipe(rid, flags, self.exactly(n))
                    continue
                buf = parts.setdefault(rid, bytearray())
                buf += self.exactly(n)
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


if __name__ == '__main__':
    a = sys.argv
    srv = socket.create_server(('127.0.0.1', int(a[a.index('--tcp') + 1])))
    while True:
        s, _ = srv.accept()
        Link(s.detach(), int(a[a.index('--port') + 1]))
