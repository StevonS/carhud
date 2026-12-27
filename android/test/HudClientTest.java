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
    /** java HudClientTest door PORT TUNNELPORT   opens the phone page's door, as PageActivity does, for a browser to try */
    static void door(int port, int tunnel) throws Exception {
        final Socket s = new Socket("127.0.0.1", tunnel); final ca.rallyhud.remote.Tunnel t = new ca.rallyhud.remote.Tunnel(s.getInputStream(), s.getOutputStream(), s);
        ServerSocket d = new ServerSocket(port, 20, InetAddress.getByName("127.0.0.1"));
        while (true) { final Socket v = d.accept(); new Thread() { public void run() { try { t.pipe(v.getInputStream(), v.getOutputStream(), v); v.close(); } catch (java.io.IOException e) { } } }.start(); }
    }
    static void check(boolean ok, String what) { if (!ok) throw new RuntimeException("FAILED: " + what); System.out.println("ok  " + what); }
    public static void main(String[] a) throws Exception {
        if (a[0].equals("door")) { door(Integer.parseInt(a[1]), Integer.parseInt(a[2])); return; }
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
