import ca.rallyhud.remote.HudClient;
import java.net.*;

/** java HudClientTest host:port  against a running server (the first address is dead on purpose) */
public class HudClientTest {
    static void check(boolean ok, String what) { if (!ok) throw new RuntimeException("FAILED: " + what); System.out.println("ok  " + what); }
    public static void main(String[] a) throws Exception {
        HudClient c = new HudClient("127.0.0.1:1", a[0]);
        HudClient.Opener o = new HudClient.Opener() { public HttpURLConnection open(URL u) throws java.io.IOException { return (HttpURLConnection) u.openConnection(Proxy.NO_PROXY); } };
        c.refresh(o); check(!c.page.isEmpty(), "reads the page: " + c.page);
        for (String p : HudClient.PAGES) { c.setPage(o, p); HudClient d = new HudClient(a[0]); d.refresh(o); check(d.page.equals(p), "switches to " + HudClient.nameOf(p)); }
        c.turn(o, 1); check(c.page.equals("map"), "next wraps round to Map"); c.turn(o, -1); check(c.page.equals("night"), "previous goes back to Night");
        c.setVoice(o, false); c.voice = true; c.refresh(o); check(!c.voice, "voice off"); c.setVoice(o, true); c.voice = false; c.refresh(o); check(c.voice, "voice on");
        c.resetTimer(o); c.hearVoice(o); check(true, "timer reset, voice sample");
        try { c.setPage(o, "nope"); check(false, "bad page"); } catch (java.io.IOException e) { check(true, "a bad page is refused"); }
        c.maps(o, "{\"title\":" + HudClient.quote("300 m \u00b7 Turn right onto \"King\" St") + "}"); check(true, "sends Google Maps' turn");
        final HudClient e2 = c; final HudClient.Opener o2 = o; final int[] got = new int[3];
        Thread th = new Thread() { public void run() { try { e2.listen(o2, new HudClient.Ear() { public void open() { got[0] = 1; } public void hear(boolean u, int rate, byte[] pcm) { got[1] = rate; got[2] = pcm.length; } }); } catch (java.io.IOException e) { } } };
        th.setDaemon(true); th.start(); Thread.sleep(700); c.hearVoice(o); Thread.sleep(6000);
        check(got[0] == 1 && got[1] > 8000 && got[2] > got[1] / 2, "hears the co-driver: " + got[2] + " bytes at " + got[1] + " Hz, still connected after a keep-alive"); if (!th.isAlive()) throw new RuntimeException("dropped");
        try { new HudClient("127.0.0.1:1").refresh(o); check(false, "x"); } catch (java.io.IOException e) { check(true, "says so when the HUD can't be reached"); }
    }
}
