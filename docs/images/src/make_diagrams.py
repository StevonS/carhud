#!/usr/bin/env python3
"""Builds the wiring diagrams in docs/images/ (plain SVG, no dependencies).

    python3 docs/images/src/make_diagrams.py

Edit the coordinates here and run it again; the .svg files are regenerated.
"""
import os
from xml.sax.saxutils import escape

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FONT = "Helvetica, Arial, sans-serif"

# wire colours (legend)
C = {
    '12v': '#d62828',     # constant 12 V
    'acc': '#f77f00',     # accessory 12 V (key on)
    'sw': '#9d0208',      # switched 12 V after the relay
    'gnd': '#222222',
    '5v': '#7b2cbf',
    'sig': '#1d70b8',     # control signals
    'data': '#2a9d8f',    # HDMI / USB / audio
    '3v3': '#e76f51',
}
INK, QUIET, LINE, FILL, FILL2 = '#1b1b1b', '#5c5c5c', '#9a9a9a', '#f6f6f4', '#ffffff'


class Svg:
    def __init__(self, w, h, title):
        self.w, self.h, self.parts = w, h, []
        self.title = title

    def add(self, s):
        self.parts.append(s)

    def text(self, x, y, s, size=13, weight=400, color=INK, anchor='start', italic=False):
        st = ' font-style="italic"' if italic else ''
        self.add(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{color}" '
                 f'text-anchor="{anchor}"{st}>{escape(s)}</text>')

    def lines(self, x, y, rows, size=12, color=QUIET, anchor='start', gap=16, weight=400):
        for i, r in enumerate(rows):
            self.text(x, y + i * gap, r, size, weight, color, anchor)

    def box(self, x, y, w, h, title=None, sub=None, fill=FILL, stroke=LINE, rx=10, dash=None, tsize=15):
        d = f' stroke-dasharray="{dash}"' if dash else ''
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="1.5"{d}/>')
        if title:
            self.text(x + 14, y + 24, title, tsize, 700)
        if sub:
            self.text(x + 14, y + 42, sub, 12, 400, QUIET)

    def wire(self, pts, color, width=3, dash=None, hops=()):
        """an orthogonal wire through pts; hops = x positions on horizontal runs where it jumps another wire"""
        d = f'M{pts[0][0]} {pts[0][1]}'
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            if y0 == y1:
                for hx in sorted(hops, reverse=(x1 < x0)):
                    if min(x0, x1) < hx < max(x0, x1):
                        s = 1 if x1 > x0 else -1
                        d += f' L{hx - 7 * s} {y0} A7 7 0 0 {1 if s > 0 else 0} {hx + 7 * s} {y0}'
            d += f' L{x1} {y1}'
        dd = f' stroke-dasharray="{dash}"' if dash else ''
        self.add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round" stroke-linecap="round"{dd}/>')

    def dot(self, x, y, color):
        self.add(f'<circle cx="{x}" cy="{y}" r="4.5" fill="{color}"/>')

    def term(self, x, y, label, side, color=INK):
        """a terminal on a box edge: small square + label inside the box"""
        self.add(f'<rect x="{x - 5}" y="{y - 5}" width="10" height="10" fill="#fff" stroke="{INK}" stroke-width="1.5"/>')
        if side == 'left':
            self.text(x + 12, y + 4, label, 12, 600, color)
        elif side == 'right':
            self.text(x - 12, y + 4, label, 12, 600, color, 'end')
        elif side == 'top':
            self.text(x, y + 22, label, 12, 600, color, 'middle')
        elif side == 'top-out':
            self.text(x + 9, y - 9, label, 12, 600, color, 'start')
        elif side == 'bottom':
            self.text(x, y - 12, label, 12, 600, color, 'middle')

    def label(self, x, y, s, color=QUIET, anchor='middle', size=11.5):
        self.text(x, y, s, size, 400, color, anchor)

    def save(self, name):
        body = '\n'.join(self.parts)
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}" '
               f'font-family="{FONT}" role="img" aria-label="{escape(self.title)}">\n<title>{escape(self.title)}</title>\n'
               f'<rect width="100%" height="100%" fill="#ffffff"/>\n{body}\n</svg>\n')
        with open(os.path.join(OUT, name), 'w') as f:
            f.write(svg)
        print('wrote', name)

    def legend(self, x, y, items, gap=150):
        for i, (key, name) in enumerate(items):
            lx = x + i * gap
            self.add(f'<line x1="{lx}" y1="{y}" x2="{lx + 30}" y2="{y}" stroke="{C[key]}" stroke-width="4" stroke-linecap="round"/>')
            self.text(lx + 38, y + 4, name, 12, 400, QUIET)


# ---------------------------------------------------------------------------------------------
def wiring_full():
    s = Svg(1500, 1160, 'CarHUD full wiring diagram')
    s.text(40, 40, 'CarHUD wiring: everything in the car', 22, 700)
    s.legend(40, 72, [('12v', 'Constant 12 V'), ('acc', 'Key-on 12 V'), ('sw', 'Switched 12 V'), ('5v', '5 V'),
                      ('gnd', 'Ground'), ('sig', 'Control signal'), ('3v3', '3.3 V'), ('data', 'HDMI / USB / audio')], gap=165)

    # --- the car ---------------------------------------------------------------------------
    s.add('<rect x="24" y="100" width="270" height="1040" rx="14" fill="#fbf7ef" stroke="#e2d6bd" stroke-dasharray="6 5"/>')
    s.text(40, 126, 'THE CAR', 12, 700, '#8a6d3b')
    s.box(40, 136, 230, 140, 'Fuse box', 'two add-a-fuse taps')
    s.term(270, 206, 'Constant 12 V · 5 A', 'right', C['12v'])
    s.term(270, 246, 'Key-on 12 V · 2 A', 'right', C['acc'])
    s.box(40, 300, 230, 80, 'Chassis ground', 'bare metal bolt')
    s.term(270, 350, 'GND', 'right')
    s.box(40, 860, 230, 100, 'OBD-II port', 'under the dash')
    s.term(270, 935, 'plug', 'right')
    s.box(40, 990, 230, 100, 'AUX input', 'car stereo, 3.5 mm')
    s.term(270, 1065, 'in', 'right')

    # --- relay board -----------------------------------------------------------------------
    s.box(350, 136, 260, 300, 'Relay board', 'auto power on / clean shutdown')
    s.lines(366, 384, ['12 V relay (10 A contacts)', 'Q1, Q2: 2N2222 · PC817', '1N4007 ×2 · resistors',
                       'detail: shutdown-circuit.svg'], 11.5)
    s.term(350, 206, '+12 V in', 'left', C['12v'])
    s.term(350, 246, 'Key-on in', 'left', C['acc'])
    s.term(350, 350, 'GND', 'left')
    for y, t, c in [(206, '+12 V out', 'sw'), (236, 'GND out', 'gnd'), (280, 'Key sense', 'sig'), (310, 'Sense GND', 'gnd'), (350, 'Hold', 'sig')]:
        s.term(610, y, t, 'right', C[c] if c != 'gnd' else INK)
    s.wire([(270, 206), (350, 206)], C['12v'], 4)
    s.label(310, 199, '18 AWG')
    s.wire([(270, 246), (350, 246)], C['acc'], 3)
    s.wire([(270, 350), (350, 350)], C['gnd'], 4)
    s.label(310, 343, '18 AWG')

    # --- converter -------------------------------------------------------------------------
    s.box(700, 136, 220, 120, 'LeMotech converter', '12 V → 5 V, 5 A, sealed')
    s.term(700, 206, 'IN +', 'left', C['sw'])
    s.term(700, 236, 'IN −', 'left')
    s.term(920, 206, 'OUT +', 'right', C['5v'])
    s.term(920, 236, 'OUT −', 'right')
    s.wire([(610, 206), (700, 206)], C['sw'], 4)
    s.wire([(610, 236), (700, 236)], C['gnd'], 4)
    s.dot(660, 206, C['sw']); s.dot(660, 236, C['gnd'])
    s.add('<g stroke="#333" stroke-width="2" fill="none"><path d="M660 206V212"/><path d="M660 230V236"/>'
          '<path d="M653 228H667L660 216Z" fill="#333"/><path d="M651 216H669M651 216l-3 -3M669 216l3 3"/></g>')
    s.add('<path d="M660 132V198" stroke="#aaa" stroke-dasharray="3 3"/>')
    s.label(660, 124, 'TVS 1.5KE24A across IN', '#333')

    # --- Raspberry Pi ----------------------------------------------------------------------
    s.box(1010, 136, 320, 340, 'Raspberry Pi 3', '3.5" debug LCD on pins 1–26', fill='#eef6ee', stroke='#8fb98f')
    s.term(1010, 206, 'micro-USB 5 V', 'left', C['5v'])
    s.term(1010, 236, 'micro-USB GND', 'left')
    s.term(1010, 280, 'pin 29 · GPIO 5', 'left', C['sig'])
    s.term(1010, 310, 'pin 30 · GND', 'left')
    s.term(1010, 350, 'pin 31 · GPIO 6', 'left', C['sig'])
    s.term(1010, 410, 'HDMI', 'left', C['data'])
    s.term(1040, 476, '33', 'bottom', C['sig'])
    s.term(1180, 476, '37', 'bottom', C['sig'])
    s.term(1250, 476, '39', 'bottom')
    s.term(1295, 476, 'USB', 'bottom', C['data'])
    s.term(1320, 476, '', 'bottom', C['data'])
    s.lines(1160, 296, ['GPIO 5: key sense (in)', 'GPIO 6: power hold (out)', 'GPIO 13: backlight (out)',
                        'GPIO 26: temperature (1-wire)'], 11.5)

    s.wire([(920, 206), (1010, 206)], C['5v'], 4)
    s.wire([(920, 236), (1010, 236)], C['gnd'], 4, hops=(955,))
    s.dot(955, 206, C['5v']); s.dot(938, 236, C['gnd'])
    s.wire([(955, 206), (955, 600), (760, 600), (760, 640)], C['5v'], 4)
    s.wire([(938, 236), (938, 585), (860, 585), (860, 640)], C['gnd'], 4)
    s.label(965, 124, 'micro-USB pigtail, 20 AWG')

    s.wire([(610, 280), (1010, 280)], C['sig'], 2.5, hops=(938, 955))
    s.wire([(610, 310), (1010, 310)], C['gnd'], 2.5, hops=(938, 955))
    s.wire([(610, 350), (1010, 350)], C['sig'], 2.5, hops=(938, 955))
    s.label(800, 273, 'key on = GPIO 5 pulled low', C['sig'])
    s.label(800, 343, 'Pi running = hold high', C['sig'])

    # --- display ---------------------------------------------------------------------------
    s.box(680, 640, 260, 220, 'Midas HUD display', 'MDT0500D2IH-HDMI · 5" 1000 nits', fill='#eef1fb', stroke='#93a4d6')
    s.term(760, 640, '5 V', 'top-out', C['5v'])
    s.term(860, 640, 'GND', 'top-out')
    s.label(694, 700, 'power: its USB port (CON3)', QUIET, 'start')
    s.term(940, 740, 'HDMI', 'right', C['data'])
    s.term(940, 780, 'pin 12 · BL enable', 'right', C['sig'])
    s.term(940, 820, 'pin 1 · 3.3 V', 'right', C['3v3'])
    s.wire([(1010, 410), (990, 410), (990, 740), (940, 740)], C['data'], 4)
    s.wire([(1040, 476), (1040, 780), (940, 780)], C['sig'], 2.5)

    # --- temperature sensor ------------------------------------------------------------------
    s.box(1080, 640, 210, 120, 'DS18B20 sensor', 'taped to the display back')
    s.term(1080, 700, 'red', 'left', C['3v3'])
    s.term(1180, 640, 'white', 'top-out', C['sig'])
    s.term(1250, 640, 'black', 'top-out')
    s.lines(1096, 730, ['4.7 kΩ between red and white', '(at the sensor)'], 11)
    s.wire([(940, 820), (1060, 820), (1060, 700), (1080, 700)], C['3v3'], 2.5)
    s.wire([(1180, 476), (1180, 640)], C['sig'], 2.5)
    s.wire([(1250, 476), (1250, 640)], C['gnd'], 2.5)

    # --- USB devices and audio ---------------------------------------------------------------
    s.box(350, 860, 260, 100, 'OBD-II adapter', 'USB ELM327 (or Bluetooth)')
    s.term(350, 935, 'plug', 'left')
    s.term(610, 935, 'USB', 'right', C['data'])
    s.wire([(270, 935), (350, 935)], C['data'], 4)
    s.wire([(1295, 476), (1295, 985), (640, 985), (640, 935), (610, 935)], C['data'], 3)

    s.box(760, 1010, 180, 100, 'USB sound card', 'any USB audio')
    s.term(760, 1065, 'out', 'left', C['data'])
    s.term(880, 1110, 'USB', 'bottom', C['data'])
    s.wire([(1320, 476), (1320, 1135), (880, 1135), (880, 1110)], C['data'], 3)
    s.box(400, 1010, 180, 100, 'Ground loop', 'isolator (stops hum)')
    s.term(580, 1065, 'in', 'right', C['data'])
    s.term(400, 1065, 'out', 'left', C['data'])
    s.wire([(760, 1065), (580, 1065)], C['data'], 3)
    s.wire([(400, 1065), (270, 1065)], C['data'], 3)
    s.label(670, 1058, '3.5 mm cable')

    # --- phone -------------------------------------------------------------------------------
    s.box(1360, 136, 120, 140, 'Phone', 'iPhone / Android')
    s.lines(1374, 200, ['Bluetooth:', 'music, calls', 'Wi-Fi hotspot:', 'GPS, nav, HUD'], 11)
    s.wire([(1330, 216), (1360, 216)], '#888', 2, dash='5 4')

    s.box(1000, 860, 270, 100, None, None, fill='#fffbe6', stroke='#e9d58a')
    s.lines(1014, 884, ['Fuse every 12 V feed at the fuse box.', 'Ground everything to one chassis bolt.',
                        'The converter is fixed at 5 V.', 'Pins 27–40 sit under the LCD:', 'solder thin wires.'], 11.5, INK)
    s.save('wiring-full.svg')


# ---------------------------------------------------------------------------------------------
# schematic symbols
def resistor(s, x, y, vertical, name, value, side='right'):
    """a resistor centred on x,y, 44 long; leads drawn by the caller to its ends"""
    if vertical:
        s.add(f'<rect x="{x - 8}" y="{y - 22}" width="16" height="44" fill="#fff" stroke="{INK}" stroke-width="2"/>')
        tx = x + 14 if side == 'right' else x - 14
        an = 'start' if side == 'right' else 'end'
        s.text(tx, y - 2, name, 12, 700, INK, an); s.text(tx, y + 13, value, 12, 400, QUIET, an)
    else:
        s.add(f'<rect x="{x - 22}" y="{y - 8}" width="44" height="16" fill="#fff" stroke="{INK}" stroke-width="2"/>')
        s.text(x, y - 14, f'{name} {value}', 12, 600, INK, 'middle')


def diode(s, x, y, up, name, value, side='right', tvs=False):
    """vertical diode centred on x,y (18 tall); up = cathode at the top"""
    a, k = (y + 9, y - 9) if up else (y - 9, y + 9)
    s.add(f'<path d="M{x - 9} {a}H{x + 9}L{x} {k}Z" fill="{INK}"/>')
    s.add(f'<path d="M{x - 10} {k}H{x + 10}" stroke="{INK}" stroke-width="2.5"/>')
    if tvs:
        s.add(f'<path d="M{x - 10} {k}l-4 {-4 if up else 4}M{x + 10} {k}l4 {4 if up else -4}" stroke="{INK}" stroke-width="2"/>')
    tx = x + 16 if side == 'right' else x - 16
    an = 'start' if side == 'right' else 'end'
    s.text(tx, y - 2, name, 12, 700, INK, an); s.text(tx, y + 13, value, 12, 400, QUIET, an)


def npn(s, cx, cy, name, value):
    """NPN transistor: base lead ends at (cx-40, cy), collector at (cx+12, cy-40), emitter at (cx+12, cy+40)"""
    s.add(f'<circle cx="{cx}" cy="{cy}" r="27" fill="#fff" stroke="{INK}" stroke-width="2"/>')
    s.add(f'<path d="M{cx - 40} {cy}H{cx - 10}M{cx - 10} {cy - 16}V{cy + 16}" stroke="{INK}" stroke-width="2.5" fill="none"/>')
    s.add(f'<path d="M{cx - 10} {cy - 8}L{cx + 12} {cy - 22}V{cy - 40}M{cx - 10} {cy + 8}L{cx + 12} {cy + 22}V{cy + 40}" stroke="{INK}" stroke-width="2" fill="none"/>')
    s.add(f'<path d="M{cx + 12} {cy + 22}l-11 -1l5 -8z" fill="{INK}"/>')
    s.text(cx + 34, cy - 2, name, 12, 700, INK); s.text(cx + 34, cy + 13, value, 12, 400, QUIET)


def gnd_sym(s, x, y):
    s.add(f'<path d="M{x - 12} {y}H{x + 12}M{x - 7} {y + 5}H{x + 7}M{x - 3} {y + 10}H{x + 3}" stroke="{INK}" stroke-width="2"/>')


def shutdown_circuit():
    s = Svg(1120, 960, 'CarHUD relay power and shutdown circuit')
    s.text(40, 40, 'Relay board: automatic power on and clean shutdown', 22, 700)
    s.lines(40, 66, ['Key on → Q1 closes the relay and the Pi boots.  Pi running → Q2 keeps the relay closed by itself.',
                     'Key off → the PC817 tells the Pi; CarHUD waits 10 s, shuts down, then drops the hold pin and the relay opens.'], 13, QUIET, gap=18)
    w = lambda pts, c, wd=2.5: s.wire(pts, c, wd)

    # rails
    w([(80, 150), (640, 150)], C['12v'], 3)
    s.text(80, 140, '+12 V constant (from the 5 A fuse tap)', 13, 700, C['12v'])
    s.wire([(80, 640), (1000, 640)], C['gnd'], 3, hops=(380,))
    s.text(80, 664, 'GND (chassis)', 13, 700, INK)
    gnd_sym(s, 1000, 646)

    # relay coil + flyback diode
    w([(330, 150), (330, 210)], C['12v'])
    s.dot(330, 150, C['12v'])
    s.add('<rect x="312" y="210" width="36" height="90" fill="#fff" stroke="#1b1b1b" stroke-width="2"/><path d="M312 300L348 210" stroke="#1b1b1b" stroke-width="1.5"/>')
    s.text(360, 250, 'Relay coil', 12, 700); s.text(360, 265, '12 V', 12, 400, QUIET)
    w([(330, 300), (330, 380)], INK)
    s.dot(330, 180, C['12v']); w([(330, 180), (240, 180), (240, 236)], C['12v'])
    diode(s, 240, 255, True, 'D1', '1N4007', 'left')
    w([(240, 264), (240, 340), (330, 340)], INK); s.dot(330, 340, INK)
    s.text(226, 300, '(stripe toward +12 V)', 11, 400, QUIET, 'end')

    # relay contacts
    s.add('<circle cx="640" cy="150" r="4" fill="#1b1b1b"/><circle cx="720" cy="150" r="4" fill="#1b1b1b"/>'
          '<path d="M640 150L712 124" stroke="#1b1b1b" stroke-width="3"/>')
    s.text(612, 112, 'COM', 12, 700, INK, 'middle'); s.text(735, 112, 'NO', 12, 700, INK, 'middle')
    s.add('<path d="M348 255H676V140" stroke="#888" stroke-width="1.5" stroke-dasharray="6 5" fill="none"/>')
    s.text(520, 246, 'coil closes the contact', 11.5, 400, QUIET, 'middle')
    w([(720, 150), (1000, 150)], C['sw'], 3)
    s.text(1000, 140, '→ converter IN +', 13, 700, C['sw'], 'end')
    s.text(680, 190, 'Relay contacts, 10 A or more', 12, 600, INK, 'middle')

    # TVS across the converter input
    s.dot(900, 150, C['sw']); w([(900, 150), (900, 370)], C['sw'])
    diode(s, 900, 390, True, 'TVS', '1.5KE24A', 'right', tvs=True)
    w([(900, 399), (900, 640)], INK); s.dot(900, 640, INK)
    s.text(1000, 630, '→ converter IN −', 13, 700, INK, 'end')

    # the two driver transistors share the coil's low side
    w([(280, 380), (522, 380)], INK); s.dot(330, 380, INK)
    npn(s, 280 - 12, 470, 'Q1', '2N2222')
    w([(280, 430), (280, 380)], INK)
    w([(280, 510), (280, 640)], INK); s.dot(280, 640, INK)
    npn(s, 510, 470, 'Q2', '2N2222')
    w([(522, 430), (522, 380)], INK)
    w([(522, 510), (522, 640)], INK); s.dot(522, 640, INK)

    # Q1 base: key-on 12 V through 4.7k, 10k to ground
    w([(80, 470), (138, 470)], C['acc'])
    s.text(80, 492, 'Key-on 12 V', 13, 700, C['acc'])
    resistor(s, 160, 470, False, 'R1', '4.7 kΩ')
    w([(182, 470), (228, 470)], INK)
    s.dot(205, 470, INK); w([(205, 470), (205, 548)], INK)
    resistor(s, 205, 570, True, 'R3', '10 kΩ', 'left')
    w([(205, 592), (205, 640)], INK); s.dot(205, 640, INK)

    # Q2 base: Pi GPIO 6 through 1k, 10k to ground
    w([(380, 700), (380, 470)], C['sig'])
    s.text(380, 722, 'Pi GPIO 6 (pin 31)', 13, 700, C['sig'], 'middle')
    s.text(380, 738, 'hold: high while running', 11.5, 400, QUIET, 'middle')
    resistor(s, 415, 470, False, 'R2', '1 kΩ')
    w([(380, 470), (393, 470)], C['sig']); w([(437, 470), (470, 470)], INK)
    s.dot(455, 470, INK); w([(455, 470), (455, 548)], INK)
    resistor(s, 455, 570, True, 'R4', '10 kΩ', 'right')
    w([(455, 592), (455, 640)], INK); s.dot(455, 640, INK)

    # key sense: PC817
    s.add('<rect x="560" y="760" width="200" height="150" rx="8" fill="#fbfbfb" stroke="#888" stroke-dasharray="5 4"/>')
    s.text(660, 782, 'PC817 optocoupler', 12, 700, INK, 'middle')
    s.text(660, 900, 'keeps 12 V away from the Pi', 11, 400, QUIET, 'middle')
    # LED inside (pins 1, 2)
    w([(560, 800), (610, 800), (610, 822)], INK); diode(s, 610, 840, False, '', '')
    w([(610, 849), (610, 870), (560, 870)], INK)
    s.add('<path d="M628 830l14 -8M628 846l14 -8" stroke="#1b1b1b" stroke-width="1.5"/>')
    # phototransistor (pins 4, 3)
    s.add('<path d="M688 815V865M688 830L720 812V800H760M688 850L720 868V870H760" stroke="#1b1b1b" stroke-width="2" fill="none"/>'
          '<path d="M720 868l-11 -2l6 -7z" fill="#1b1b1b"/>')
    s.text(552, 793, '1', 11, 700, QUIET, 'end'); s.text(552, 863, '2', 11, 700, QUIET, 'end')
    s.text(768, 793, '4', 11, 700, QUIET); s.text(768, 863, '3', 11, 700, QUIET)
    # its inputs
    w([(80, 800), (178, 800)], C['acc'])
    s.text(80, 790, 'Key-on 12 V', 13, 700, C['acc'])
    resistor(s, 200, 800, False, 'R5', '2.2 kΩ')
    w([(222, 800), (560, 800)], INK)
    s.dot(470, 800, INK); s.dot(470, 870, INK)
    w([(470, 800), (470, 826)], INK); diode(s, 470, 835, True, 'D2', '1N4007', 'left'); w([(470, 844), (470, 870)], INK)
    w([(560, 870), (430, 870), (430, 930)], INK); gnd_sym(s, 430, 930)
    # its outputs to the Pi
    w([(760, 800), (1000, 800)], C['sig'])
    s.text(1000, 790, 'Pi GPIO 5 (pin 29)', 13, 700, C['sig'], 'end')
    s.text(1000, 820, 'key sense: low = key on', 11.5, 400, QUIET, 'end')
    w([(760, 870), (1000, 870)], INK)
    s.text(1000, 860, 'Pi GND (pin 30)', 13, 700, INK, 'end')
    s.save('shutdown-circuit.svg')


def pi_header():
    s = Svg(1000, 730, 'Raspberry Pi 3 header pins used by CarHUD')
    s.text(40, 40, 'Raspberry Pi 3 header: what goes where', 22, 700)
    s.text(40, 64, 'Looking down at the Pi, USB ports at the bottom. Pin 1 is the square pad, at the end away from the USB ports.', 13, 400, QUIET)
    names = {1: '3.3 V', 2: '5 V', 3: 'GPIO 2', 4: '5 V', 5: 'GPIO 3', 6: 'GND', 7: 'GPIO 4', 8: 'GPIO 14', 9: 'GND', 10: 'GPIO 15',
             11: 'GPIO 17 · touch IRQ', 12: 'GPIO 18', 13: 'GPIO 27', 14: 'GND', 15: 'GPIO 22', 16: 'GPIO 23', 17: '3.3 V',
             18: 'GPIO 24 · LCD DC', 19: 'GPIO 10 · SPI MOSI', 20: 'GND', 21: 'GPIO 9 · SPI MISO', 22: 'GPIO 25 · LCD reset',
             23: 'GPIO 11 · SPI clock', 24: 'GPIO 8 · LCD select', 25: 'GND', 26: 'GPIO 7 · touch select',
             27: 'ID_SD', 28: 'ID_SC', 29: 'GPIO 5', 30: 'GND', 31: 'GPIO 6', 32: 'GPIO 12', 33: 'GPIO 13', 34: 'GND',
             35: 'GPIO 19', 36: 'GPIO 16', 37: 'GPIO 26', 38: 'GPIO 20', 39: 'GND', 40: 'GPIO 21'}
    used = {29: ('Key sense ← PC817', C['sig']), 30: ('to PC817', INK), 31: ('Power hold → Q2 (relay)', C['sig']),
            33: ('Backlight → display pin 12', C['sig']), 37: ('Temperature ← DS18B20', C['sig']), 39: ('to DS18B20', INK)}
    x1, x2, y0, dy = 470, 530, 136, 26
    s.add(f'<rect x="{x1 - 40}" y="{y0 - 18}" width="{x2 - x1 + 80}" height="{dy * 20 + 10}" rx="6" fill="#2f2f2f"/>')
    s.add(f'<rect x="{x1 - 48}" y="{y0 - 24}" width="{x2 - x1 + 96}" height="{dy * 13 + 8}" rx="8" fill="#b9d7f0" fill-opacity="0.55" stroke="#4d8fca" stroke-width="1.5"/>')
    s.text((x1 + x2) / 2, y0 - 32, 'The 3.5" LCD plugs onto pins 1–26', 12, 700, '#1d5f99', 'middle')
    for n in range(1, 41):
        row = (n - 1) // 2
        x = x1 if n % 2 else x2
        y = y0 + row * dy
        name = names[n]
        if n in used:
            col = used[n][1]
            fill = col
        elif n <= 26:
            col, fill = '#7a9cbf', '#cfd8e3'
        else:
            col, fill = '#9a9a9a', '#e8e8e8'
        if n == 1:
            s.add(f'<rect x="{x - 8}" y="{y - 8}" width="16" height="16" fill="{fill}" stroke="#fff" stroke-width="1.5"/>')
        else:
            s.add(f'<circle cx="{x}" cy="{y}" r="8" fill="{fill}" stroke="#fff" stroke-width="1.5"/>')
        num_x, lab_x, an = (x - 16, x - 64, 'end') if n % 2 else (x + 16, x + 64, 'start')
        s.text(num_x, y + 4, str(n), 11, 700, '#e6e6e6', 'end' if n % 2 else 'start')
        label = (name + ('  —  ' + used[n][0] if name != 'GND' else ' ' + used[n][0])) if n in used else name
        s.text(lab_x, y + 4, label, 12.5, 700 if n in used else 400, used[n][1] if n in used else (QUIET if n > 26 else '#4a6f96'), an)
    # legend
    ly = 694
    for i, (fill, t) in enumerate([('#cfd8e3', 'Under the 3.5" LCD (used by it or covered)'), (C['sig'], 'Wired for CarHUD'), ('#e8e8e8', 'Free')]):
        lx = 40 + i * 330
        s.add(f'<circle cx="{lx + 8}" cy="{ly - 4}" r="8" fill="{fill}"/>')
        s.text(lx + 24, ly, t, 12.5, 400, QUIET)
    s.save('pi-header.svg')


def hud_mounting():
    s = Svg(1000, 600, 'How the HUD display sits on the dash')
    s.text(40, 40, 'Mounting the HUD display (side view)', 22, 700)
    s.text(40, 64, 'The display lies face up under the windshield; the glass reflects it toward the driver.', 13, 400, QUIET)
    # dash
    s.add('<path d="M110 400H760L800 470V560H110Z" fill="#d9d6cf" stroke="#9c978c" stroke-width="1.5"/>')
    s.text(140, 440, 'Dashboard', 14, 700, '#6b665c')
    # windshield (base at the front of the dash, leaning back toward the driver)
    s.add('<path d="M770 400L520 110" stroke="#5aa9d6" stroke-width="9" stroke-linecap="round" opacity="0.85"/>')
    s.add('<path d="M700 319L604 207" stroke="#f4a261" stroke-width="4" stroke-linecap="round"/>')
    # display in its hood
    s.add('<path d="M520 400V350H600" fill="none" stroke="#555" stroke-width="5" stroke-linejoin="round"/>')
    s.add('<rect x="560" y="386" width="120" height="14" rx="2" fill="#1d2b44"/>')
    s.add('<rect x="566" y="383" width="108" height="4" fill="#7fd1ff"/>')
    s.add('<path d="M545 404V422M560 404V422M575 404V422" stroke="#777" stroke-width="2"/>')
    # light path
    s.add('<path d="M620 383L650 262" stroke="#f2c94c" stroke-width="3" stroke-dasharray="7 5"/>')
    s.add('<path d="M650 262L215 205" stroke="#f2c94c" stroke-width="3"/>')
    s.add('<path d="M650 262L930 299" stroke="#f2c94c" stroke-width="2" stroke-dasharray="3 6" opacity="0.8"/>')
    s.add('<path d="M228 207l-14 -2l11 -9z" fill="#f2c94c"/>')
    # driver
    s.add('<circle cx="180" cy="205" r="26" fill="#fff" stroke="#555" stroke-width="2"/><circle cx="196" cy="203" r="4" fill="#555"/>')
    s.text(180, 255, 'Driver', 14, 700, INK, 'middle')
    s.add('<rect x="905" y="280" width="54" height="34" rx="4" fill="#fff6d8" stroke="#f2c94c" stroke-dasharray="4 3"/>')
    s.text(932, 302, '88', 15, 700, '#b8860b', 'middle')
    # labels
    callouts = [  # label x, y, title, sub, leader from, leader to
        (400, 140, 'Windshield + HUD film', 'the film stops the double image', (480, 150), (588, 192)),
        (890, 345, 'Picture appears out here', 'floating past the hood', (925, 328), (932, 316)),
        (330, 330, 'Hood / sun shade', 'blocks sun; only the glass sees it', (440, 340), (522, 352)),
        (690, 520, 'Display face up', 'CarHUD mirrors the picture', (680, 504), (625, 402)),
        (330, 525, 'Vents, air gap behind', 'the display is rated to 70 °C', (420, 512), (558, 420)),
    ]
    for x, y, t, sub, (lx, ly), (px, py) in callouts:
        s.add(f'<path d="M{lx} {ly}L{px} {py}" stroke="#aaa" stroke-dasharray="3 3"/>')
        s.add(f'<circle cx="{px}" cy="{py}" r="3" fill="#888"/>')
        s.text(x, y, t, 13, 700, INK, 'middle'); s.text(x, y + 16, sub, 11.5, 400, QUIET, 'middle')
    s.save('hud-mounting.svg')


if __name__ == '__main__':
    wiring_full()
    shutdown_circuit()
    pi_header()
    hud_mounting()
