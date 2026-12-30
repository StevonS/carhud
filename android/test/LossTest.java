import ca.rallyhud.remote.*;
import java.io.*;
import java.net.*;

/** LossTest TUNNELPORT SECONDS: drives for a while over a line that loses bytes (test/lossy.py): positions, page changes, live readings and
 *  the co-driver's open line at once, connecting again when the line says it's dead, like BtLine does. Prints how much got through. */
public class LossTest {
    static volatile Tunnel t; static volatile int lines, page, pageOk, live, liveOk; static volatile long until;
    static final HudClient.Opener NO = new HudClient.Opener() { public HttpURLConnection open(URL u) throws IOException { throw new IOException("no Wi-Fi"); } };
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { } }
    public static void main(final String[] a) throws Exception {
        until = System.currentTimeMillis() + Integer.parseInt(a[1]) * 1000L; final HudClient c = new HudClient("127.0.0.1:1");
        go(new Runnable() { public void run() { while (true) try { Socket s = new Socket("127.0.0.1", Integer.parseInt(a[0])); t = new Tunnel(s.getInputStream(), s.getOutputStream(), s); c.tunnel = t; lines++; t.join(); System.out.println("  line ended: " + t.why); sleep(4000); } catch (Exception e) { sleep(1000); } } });
        sleep(500);
        go(new Runnable() { public void run() { while (true) { try { c.listen(NO, new HudClient.Ear() { public void hear(boolean u, int r, byte[] b) { } public void open() { } }); } catch (IOException e) { } sleep(1000); } } });
        go(new Runnable() { public void run() { while (true) { page++; try { c.setPage(NO, page % 2 == 0 ? "map" : "engine"); pageOk++; } catch (IOException e) { } sleep(4000); } } });
        go(new Runnable() { public void run() { while (true) { live++; try { c.live(NO); liveOk++; } catch (IOException e) { } sleep(2000); } } });
        int n = 0, ok = 0; long last = System.currentTimeMillis(), worst = 0;
        while (System.currentTimeMillis() < until) { n++; try { c.gps(NO, "{\"app\":true,\"time\":" + System.currentTimeMillis() + ",\"lat\":43.36,\"lon\":-80.31,\"accuracy\":5,\"speed\":14,\"heading\":2}"); ok++; last = System.currentTimeMillis(); } catch (IOException e) { } worst = Math.max(worst, System.currentTimeMillis() - last); sleep(1000); }
        System.out.println("positions " + ok + " of " + Integer.parseInt(a[1]) + " s, longest gap " + worst / 1000 + " s; pages " + pageOk + "/" + page + "; live " + liveOk + "/" + live + "; connections " + lines); System.exit(0);
    }
    static void go(Runnable r) { Thread x = new Thread(r); x.setDaemon(true); x.start(); }
}
