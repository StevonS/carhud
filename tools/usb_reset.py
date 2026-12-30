#!/usr/bin/env python3
"""Starts one USB serial adapter's connection again, like pulling the cable out and in: python3 usb_reset.py /dev/ttyUSB0"""
import fcntl
import os
import sys

USBDEVFS_RESET = 0x5514
name = os.path.basename(os.path.realpath(sys.argv[1]))
at = os.path.realpath('/sys/class/tty/%s/device' % name)
while at != '/' and not os.path.exists(at + '/busnum'):
    at = os.path.dirname(at)
if at == '/':
    sys.exit('%s is not a USB adapter' % name)
num = [int(open(at + '/' + f).read()) for f in ('busnum', 'devnum')]
try:
    fd = os.open('/dev/bus/usb/%03d/%03d' % tuple(num), os.O_WRONLY)
    fcntl.ioctl(fd, USBDEVFS_RESET, 0)
except OSError as e:
    sys.exit('could not restart it: %s' % e)
print('restarted')
