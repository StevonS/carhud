#!/usr/bin/env python3
"""bt_uart.py CONFIG.TXT "MODEL"   a slower line between a Raspberry Pi 3 Model B and its own Bluetooth chip.

That board has no flow control on the line: when the Pi is busy, or its power dips, bytes get lost, the kernel says
"Frame reassembly failed" and the phone's connection drops. Slower leaves more time to read each one. 460800 still
carries far more than the app needs. Goes at the top of config.txt, above any overlay or section, so it's sure to belong
to the board itself. A speed you set yourself is left alone. Prints "changed" when a restart is needed."""
import os, re, sys
path, model = sys.argv[1], sys.argv[2].replace('\0', '')
if not re.search(r'Raspberry Pi (3 Model B Rev|Zero W Rev)', model):
    sys.exit()                      # the 3B+, 4 and later have flow control
text = open(path, encoding='utf-8', errors='surrogateescape').read()
if re.search(r'^\s*dtparam=.*krnbt_baudrate', text, re.M):
    sys.exit()
new = '# RallyHUD: a slower, steadier line to the Bluetooth chip (this board has no flow control on it)\ndtparam=krnbt_baudrate=460800\n\n' + text
with open(path + '.new', 'w', encoding='utf-8', errors='surrogateescape') as f:
    f.write(new); f.flush(); os.fsync(f.fileno())
if not os.path.exists(path + '.before-rallyhud'):
    open(path + '.before-rallyhud', 'w', encoding='utf-8', errors='surrogateescape').write(text)
os.replace(path + '.new', path)
print('changed')
