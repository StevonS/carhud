import ca.rallyhud.remote.*;
import java.net.*;

/** java HudPickTest TUNNELPORT [none]   changes between the two HUDs over the Bluetooth framing (bt_link.py --tcp); none: a Pi without the Evangelion one */
public class HudPickTest {
    static void check(boolean ok, String what) { if (!ok) throw new RuntimeException("FAILED: " + what); System.out.println("ok  " + what); }
    public static void main(String[] a) throws Exception {
        HudClient.Opener no = new HudClient.Opener() { public HttpURLConnection open(URL u) throws java.io.IOException { throw new java.io.IOException("no Wi-Fi"); } };
        Socket s = new Socket("127.0.0.1", Integer.parseInt(a[0])); HudClient c = new HudClient("127.0.0.1:1"); c.tunnel = new Tunnel(s.getInputStream(), s.getOutputStream(), s);
        c.setHud(no, "rally"); check(!c.plain && !c.page.isEmpty(), "rally: its pages are there, " + c.page); check(c.huds.startsWith("{\"hud\":\"rally\""), "says which one is on: " + c.huds);
        if (a.length > 1) { c.setHud(no, "eva"); check(!c.plain && c.huds.contains("carhud update") && c.huds.contains("\"ready\":false"), "without it: stays on rally and says why"); System.exit(0); }
        long t = System.currentTimeMillis(); c.setHud(no, "eva"); check(c.plain, "Evangelion chosen, answered in " + (System.currentTimeMillis() - t) + " ms");
        while (!c.huds.contains("\"shown\":\"eva\"")) { check(System.currentTimeMillis() - t < 60000, "waiting"); Thread.sleep(500); c.refresh(no); } check(c.plain, "on the screen after " + (System.currentTimeMillis() - t) + " ms");
        c.refresh(no); check(c.plain && c.huds.contains("\"hud\":\"eva\"") && !c.voice, "and still after asking again: no pages, no voice");
        c.setHud(no, "rally"); check(!c.plain, "back to rally"); c.setPage(no, "engine"); check(c.page.equals("engine"), "and its pages work"); System.exit(0);
    }
}
