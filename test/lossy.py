#!/usr/bin/env python3
"""lossy.py LISTEN TO EVERY [up|down|both]   passes a connection on and now and then leaves out a piece, the way the Pi 3's line to its
Bluetooth chip does. EVERY: seconds between losses, on average. For android/test/LossTest.java"""
import random, socket, sys, threading, time
listen, to, every, way = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), (sys.argv + ['up'])[4]
random.seed(7); lost = 0
def carry(a, b, bad):
    global lost
    due = time.time() + random.uniform(.5, 1.5) * every
    try:
        while True:
            d = a.recv(990)                    # about one Bluetooth packet
            if not d: break
            if bad and time.time() > due and len(d) > 3:
                i = random.randrange(len(d)); d = d[:i] + d[i + random.randrange(1, 400):]; lost += 1; due = time.time() + random.uniform(.5, 1.5) * every
            b.sendall(d)
    except OSError: pass
    for s in (a, b):
        try: s.shutdown(2)
        except OSError: pass
srv = socket.create_server(('127.0.0.1', listen))
while True:
    a, _ = srv.accept(); b = socket.create_connection(('127.0.0.1', to))
    threading.Thread(target=carry, args=(a, b, way != 'down'), daemon=True).start(); threading.Thread(target=carry, args=(b, a, way != 'up'), daemon=True).start()
