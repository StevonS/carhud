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
        try { new HudClient("127.0.0.1:1").refresh(o); check(false, "x"); } catch (java.io.IOException e) { check(true, "says so when the HUD can't be reached"); }
    }
}
