import ca.rallyhud.remote.HudClient;
import java.net.*;

/** java HudClientTest host:port  against a running server (the first address is dead on purpose) */
public class HudClientTest {
    /** the same commands over the Bluetooth framing (bt_link.py --tcp): sizes, a slow line, a blocked command, a lost line */
    static void tunnel(int port, final HudClient.Opener no) throws Exception {
        final Socket s = new Socket("127.0.0.1", port); final long[] sent = new long[1];
        java.io.OutputStream slow = new java.io.FilterOutputStream(s.getOutputStream()) { public void write(byte[] b) throws java.io.IOException { try { Thread.sleep(b.length * 1000L / 90000); } catch (InterruptedException e) { } sent[0] += b.length; out.write(b); } };      // about what Bluetooth manages
        final HudClient c = new HudClient("127.0.0.1:1"); c.tunnel = new ca.rallyhud.remote.Tunnel(s.getInputStream(), slow, s);
        c.refresh(no); check(!c.page.isEmpty(), "Bluetooth: reads the page"); c.setPage(no, "grip"); check(c.page.equals("grip"), "Bluetooth: changes the page");
        try { c.tunnel.call("POST", "/api/system/reboot", "{}", 3000); check(false, "x"); } catch (java.io.IOException e) { check(e.getMessage().contains("403"), "Bluetooth: system commands are blocked"); }
        final int[] got = new int[2]; new Thread() { public void run() { try { c.listen(no, new HudClient.Ear() { public void open() { } public void hear(boolean u, int r, byte[] p) { got[0] = r; got[1] = p.length; } }); } catch (java.io.IOException e) { } } }.start();
        Thread.sleep(500); long t0 = System.currentTimeMillis(); c.hearVoice(no); while (got[1] == 0 && System.currentTimeMillis() - t0 < 3000) Thread.sleep(5); check(got[0] > 8000 && got[1] > got[0] / 2, "Bluetooth: hears the co-driver after " + (System.currentTimeMillis() - t0) + " ms");
        StringBuilder b = new StringBuilder("{\"elements\":["); java.util.Random r = new java.util.Random(1);
        for (int i = 0; i < 2500; i++) { b.append(i > 0 ? "," : "").append("{\"type\":\"way\",\"id\":" + (1000000 + r.nextInt(9000000)) + ",\"tags\":{\"name\":\"Street " + i + "\",\"highway\":\"residential\"},\"geometry\":["); double la = 43.3 + r.nextDouble() / 10, lo = -80.3 + r.nextDouble() / 10; for (int k = 0; k < 14; k++) { la += (r.nextDouble() - .5) / 1000; lo += (r.nextDouble() - .5) / 1000; b.append(k > 0 ? "," : "").append(String.format(java.util.Locale.US, "{\"lat\":%.7f,\"lon\":%.7f}", la, lo)); } b.append("]}"); }
        final String big = b.append("]}").toString(); final long[] took = new long[1]; Thread m = new Thread() { public void run() { try { long t = System.currentTimeMillis(); c.roads(no, big); took[0] = System.currentTimeMillis() - t; } catch (java.io.IOException e) { System.out.println(e); } } }; long before = sent[0]; m.start(); Thread.sleep(200);
        long worst = 0; int n = 0; while (m.isAlive()) { long t = System.currentTimeMillis(); c.gps(no, "{\"app\":true,\"lat\":43.36,\"lon\":-80.31,\"speed\":14,\"heading\":0}"); worst = Math.max(worst, System.currentTimeMillis() - t); n++; Thread.sleep(300); }
        check(took[0] > 0 && worst < 1000, "Bluetooth: a " + big.length() / 1000 + " KB map (" + (sent[0] - before) / 1000 + " KB zipped) in " + took[0] + " ms; positions meanwhile took at most " + worst + " ms (" + n + ")");
        s.close(); Thread.sleep(300); check(!c.tunnel.alive(), "Bluetooth: notices a lost line"); try { c.refresh(no); check(false, "x"); } catch (java.io.IOException e) { check(true, "Bluetooth: and falls back to Wi-Fi"); }
    }
    /** Bluetooth as Android really does it: takes everything at once, delivers it at 30 KB/s; and it can freeze without closing */
    static volatile boolean frozen; static volatile int rate = 30000;
    static Socket slowly(final int port) throws Exception {
        final ServerSocket d = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")); final Socket me = new Socket("127.0.0.1", d.getLocalPort()), him = d.accept(), pi = new Socket("127.0.0.1", port); him.setReceiveBufferSize(4096);
        for (int k = 0; k < 2; k++) { final Socket a = k == 0 ? him : pi, b = k == 0 ? pi : him; final java.util.concurrent.LinkedBlockingQueue<byte[]> q = k == 0 ? new java.util.concurrent.LinkedBlockingQueue<byte[]>() : new java.util.concurrent.LinkedBlockingQueue<byte[]>(25);      // the Pi's side takes 50 KB and then makes it wait
            Thread r = new Thread() { public void run() { try { byte[] x = new byte[2048]; for (int n; (n = a.getInputStream().read(x)) > 0; ) q.put(java.util.Arrays.copyOf(x, n)); q.put(new byte[0]); } catch (Exception e) { } } }; r.setDaemon(true); r.start();
            Thread w = new Thread() { public void run() { try { for (byte[] x; (x = q.take()).length > 0; ) { Thread.sleep(x.length * 1000L / rate); while (frozen) Thread.sleep(50); b.getOutputStream().write(x); } b.close(); } catch (Exception e) { } } }; w.setDaemon(true); w.start(); }
        return me;
    }
    /** java HudClientTest rough TUNNELPORT */
    static void rough(int port) throws Exception {
        HudClient.Opener no = new HudClient.Opener() { public HttpURLConnection open(URL u) throws java.io.IOException { throw new java.io.IOException("no Wi-Fi"); } };
        Socket s = slowly(port); final HudClient c = new HudClient("127.0.0.1:1"); c.tunnel = new ca.rallyhud.remote.Tunnel(s.getInputStream(), s.getOutputStream(), s);
        java.util.Random r = new java.util.Random(1); StringBuilder b = new StringBuilder("{\"elements\":["); for (int i = 0; i < 2500; i++) { b.append(i > 0 ? "," : "").append("{\"type\":\"way\",\"tags\":{\"name\":\"Street " + i + "\",\"highway\":\"residential\"},\"geometry\":["); for (int k = 0; k < 14; k++) b.append(k > 0 ? "," : "").append(String.format(java.util.Locale.US, "{\"lat\":%.7f,\"lon\":%.7f}", 43.3 + r.nextDouble() / 10, -80.3 + r.nextDouble() / 10)); b.append("]}"); } final String big = b.append("]}").toString();
        final long[] took = new long[1]; final HudClient.Opener o = no; final long t0 = System.currentTimeMillis();
        Thread m = new Thread() { public void run() { try { c.roads(o, big); took[0] = System.currentTimeMillis() - t0; } catch (java.io.IOException e) { System.out.println("map: " + e); } } }; m.start(); Thread.sleep(300);
        long worst = 0; int n = 0, bad = 0; while (m.isAlive()) { long t = System.currentTimeMillis(); try { c.gps(no, "{\"app\":true,\"lat\":43.36,\"lon\":-80.31,\"speed\":14,\"heading\":0}"); n++; } catch (java.io.IOException e) { bad++; if (!c.tunnel.alive()) break; } worst = Math.max(worst, System.currentTimeMillis() - t); Thread.sleep(300); }
        check(c.tunnel.alive() && took[0] > 0 && bad == 0, "slow line: a map in " + took[0] / 1000 + " s, " + n + " positions meanwhile, the slowest " + worst + " ms, " + bad + " lost");
        frozen = true; long t = System.currentTimeMillis(); try { c.gps(no, "{\"app\":true,\"lat\":43.36,\"lon\":-80.31}"); check(false, "x"); } catch (java.io.IOException e) { } Thread.sleep(3000); frozen = false; Thread.sleep(1500);
        check(c.tunnel.alive(), "11 s without radio: the line survives"); c.refresh(no); check(true, "and works again");
        frozen = true; t = System.currentTimeMillis(); while (c.tunnel.alive() && System.currentTimeMillis() - t < 40000) Thread.sleep(100); check(!c.tunnel.alive() && c.tunnel.why.contains("no answer"), "a dead line is given up after " + (System.currentTimeMillis() - t) / 1000 + " s: " + c.tunnel.why); frozen = false;
        s = new Socket("127.0.0.1", port); c.tunnel = new ca.rallyhud.remote.Tunnel(s.getInputStream(), s.getOutputStream(), s); c.refresh(no); check(true, "and a new one works");
    }
    /** java HudClientTest door PORT TUNNELPORT   opens the phone page's door, as PageActivity does, for a browser to try */
    static void door(int port, int tunnel, int speed) throws Exception {
        rate = speed; final Socket s = speed > 0 ? slowly(tunnel) : new Socket("127.0.0.1", tunnel); final ca.rallyhud.remote.Tunnel t = new ca.rallyhud.remote.Tunnel(s.getInputStream(), s.getOutputStream(), s);
        if (speed > 0) { final HudClient c = new HudClient("127.0.0.1:1"); c.tunnel = t; new Thread() { public void run() { int bad = 0, n = 0; long worst = 0; try { while (t.alive()) { long at = System.currentTimeMillis(); try { c.gps(null, "{\"app\":true,\"lat\":43.36,\"lon\":-80.31,\"speed\":14,\"heading\":0}"); } catch (java.io.IOException e) { bad++; } n++; worst = Math.max(worst, System.currentTimeMillis() - at); System.out.println("positions " + n + ", lost " + bad + ", slowest " + worst + " ms"); Thread.sleep(1000); } System.out.println("line gone: " + t.why); } catch (InterruptedException e) { } } }.start(); }
        ServerSocket d = new ServerSocket(port, 20, InetAddress.getByName("127.0.0.1"));
        while (true) { final Socket v = d.accept(); new Thread() { public void run() { try { t.pipe(v.getInputStream(), v.getOutputStream(), v); v.close(); } catch (java.io.IOException e) { } } }.start(); }
    }
    static void check(boolean ok, String what) { if (!ok) throw new RuntimeException("FAILED: " + what); System.out.println("ok  " + what); }
    public static void main(String[] a) throws Exception {
        if (a[0].equals("door")) { door(Integer.parseInt(a[1]), Integer.parseInt(a[2]), a.length > 3 ? Integer.parseInt(a[3]) : 0); return; }
        if (a[0].equals("trip")) { Socket s = new Socket("127.0.0.1", Integer.parseInt(a[1])); HudClient c = new HudClient("127.0.0.1:1"); c.tunnel = new ca.rallyhud.remote.Tunnel(s.getInputStream(), s.getOutputStream(), s); System.out.println(c.trip(null)); return; }      // the grades, as the phone gets them
        if (a[0].equals("rough")) { rough(Integer.parseInt(a[1])); return; }
        HudClient c = new HudClient("127.0.0.1:1", a[0]);
        HudClient.Opener o = new HudClient.Opener() { public HttpURLConnection open(URL u) throws java.io.IOException { return (HttpURLConnection) u.openConnection(Proxy.NO_PROXY); } };
        c.refresh(o); check(!c.page.isEmpty(), "reads the page: " + c.page);
        check(c.hudVersion.matches("\\d+\\.\\d+\\.\\d+") && c.appVersion.matches("\\d+\\.\\d+"), "reads the versions: HUD " + c.hudVersion + ", app " + c.appVersion);
        check(HudClient.newer("3.10", "3.9") && !HudClient.newer("3.1", "3.1") && !HudClient.newer("", "3.1") && HudClient.newer("4.0", "3.9.2"), "knows which version is newer");
        for (String p : HudClient.PAGES) { c.setPage(o, p); HudClient d = new HudClient(a[0]); d.refresh(o); check(d.page.equals(p), "switches to " + HudClient.nameOf(p)); }
        c.turn(o, 1); check(c.page.equals("map"), "next wraps round to Map"); c.turn(o, -1); check(c.page.equals("night"), "previous goes back to Night");
        c.setVoice(o, false); c.voice = true; c.refresh(o); check(!c.voice, "voice off"); c.setVoice(o, true); c.voice = false; c.refresh(o); check(c.voice, "voice on");
        c.resetTimer(o); c.hearVoice(o); check(true, "timer reset, voice sample");
        try { c.setPage(o, "nope"); check(false, "bad page"); } catch (java.io.IOException e) { check(true, "a bad page is refused"); }
        c.maps(o, "{\"title\":" + HudClient.quote("300 m \u00b7 Turn right onto \"King\" St") + "}"); check(true, "sends Google Maps' turn");
        String ask = c.gps(o, "{\"app\":true,\"lat\":43.36,\"lon\":-80.31,\"accuracy\":5,\"speed\":14.0,\"heading\":null}"); check(ask.contains("around:3500,43.36000,-80.31000"), "sends the position, is asked for the roads there");
        check(!c.gps(o, "{\"app\":true,\"lat\":43.3601,\"lon\":-80.31,\"accuracy\":5,\"speed\":14.0,\"heading\":0.0}").contains("url"), "asked only once");
        c.roads(o, "{\"elements\":[{\"type\":\"way\",\"tags\":{\"name\":\"Main St\",\"highway\":\"tertiary\"},\"geometry\":[{\"lat\":43.355,\"lon\":-80.31},{\"lat\":43.37,\"lon\":-80.31}]}]}");
        check(!c.gps(o, "{\"app\":true,\"lat\":43.3602,\"lon\":-80.31,\"accuracy\":5,\"speed\":14.0,\"heading\":0.0}").contains("url"), "roads delivered"); 
        check(c.gps(o, "{\"app\":true,\"lat\":43.40,\"lon\":-80.31,\"accuracy\":5,\"speed\":14.0,\"heading\":0.0}").equals("{}"), "4 km on: waits half a minute between downloads");
        final HudClient e2 = c; final HudClient.Opener o2 = o; final int[] got = new int[3];
        Thread th = new Thread() { public void run() { try { e2.listen(o2, new HudClient.Ear() { public void open() { got[0] = 1; } public void hear(boolean u, int rate, byte[] pcm) { got[1] = rate; got[2] = pcm.length; } }); } catch (java.io.IOException e) { } } };
        th.setDaemon(true); th.start(); Thread.sleep(700); c.hearVoice(o); Thread.sleep(6000);
        check(got[0] == 1 && got[1] > 8000 && got[2] > got[1] / 2, "hears the co-driver: " + got[2] + " bytes at " + got[1] + " Hz, still connected after a keep-alive"); if (!th.isAlive()) throw new RuntimeException("dropped");
        if (a.length > 1) tunnel(Integer.parseInt(a[1]), o);
        try { new HudClient("127.0.0.1:1").refresh(o); check(false, "x"); } catch (java.io.IOException e) { check(true, "says so when the HUD can't be reached"); }
    }
}
