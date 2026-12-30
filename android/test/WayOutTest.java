package ca.rallyhud.remote;

import java.io.*;
import java.net.*;

/** WayOutTest PORT [PROXYHOST:PORT]: this program is the phone; bt_link.py --tcp PORT --proxy N is the Pi. Stays until it's stopped */
public class WayOutTest {
    public static void main(final String[] a) throws Exception {
        Tunnel.internet = new Tunnel.Dialer() { @Override public Socket dial(String host, int port) throws IOException {
            System.out.println("dial " + host + ":" + port); if (a.length < 2) return new Socket(host, port);
            String[] p = a[1].split(":"); Socket s = new Socket(p[0], Integer.parseInt(p[1])); s.getOutputStream().write(("CONNECT " + host + ":" + port + " HTTP/1.1\r\nHost: " + host + ":" + port + "\r\n\r\n").getBytes());
            int n = 0; StringBuilder h = new StringBuilder(); while (n < 4) { int c = s.getInputStream().read(); if (c < 0) throw new IOException("no proxy"); h.append((char) c); n = c == "\r\n\r\n".charAt(n) ? n + 1 : c == '\r' ? 1 : 0; } if (!h.toString().contains(" 200")) throw new IOException(h.toString()); return s;
        } };
        Socket s = new Socket("127.0.0.1", Integer.parseInt(a[0])); Tunnel t = new Tunnel(s.getInputStream(), s.getOutputStream(), s); System.out.println("up"); t.join(); System.out.println("ended: " + t.why);
    }
}
