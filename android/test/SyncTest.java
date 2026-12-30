package ca.rallyhud.remote;

import java.io.*;
import java.net.*;
import org.json.*;

/** SyncTest BTPORT FOLDER: a drive on which the line drops; what the phone kept gets to the HUD afterwards, also after the app restarted */
public class SyncTest {
    static void ok(String what, boolean b) { System.out.println((b ? "ok      " : "FAILED  ") + what); if (!b) System.exit(1); }
    static HudClient on(int port) throws IOException { HudClient c = new HudClient("127.0.0.1:1"); Socket s = new Socket("127.0.0.1", port); c.tunnel = new Tunnel(s.getInputStream(), s.getOutputStream(), s); return c; }
    public static void main(String[] a) throws Exception {
        File d = new File(a[1]); d.mkdirs(); final HudClient[] c = { on(Integer.parseInt(a[0])) }; FixLog f = new FixLog(new File(d, "fixes.txt")); boolean cut = false;
        final HudClient.Opener o = u -> { throw new IOException("no Wi-Fi"); }; TripStore.Pi pi = (m, p, b, ms) -> c[0].trips(o, m, p, b, ms);
        for (int i = 0; i < 40; i++) {                                 // 60 km/h north
            double lat = 43.36 + i * 16.67 / 111195; long t = System.currentTimeMillis();
            if (i == 15) { c[0].tunnel.close(); cut = true; } if (i == 30) { c[0] = on(Integer.parseInt(a[0])); cut = false; }
            if (cut) f.add(t, lat, -80.31, 5, 60, 0, 300);
            else c[0].gps(o, "{\"app\":true,\"time\":" + t + ",\"alt\":300,\"lat\":" + lat + ",\"lon\":-80.31,\"accuracy\":5,\"speed\":16.67,\"heading\":0}");
            Thread.sleep(1000);
        }
        ok("kept 15 positions while the line was down", f.size() == 15); f.add(System.currentTimeMillis(), 43.4, -80.31, Double.NaN, Double.NaN, Double.NaN, Double.NaN);
        f = new FixLog(new File(d, "fixes.txt")); ok("they survive a restart of the app", f.size() == 16);
        ok("handed over", f.send(pi) && f.size() == 0 && !f.send(pi) && !new File(d, "fixes.txt").exists());
        c[0].trips(o, "POST", "/api/trips/end", "{}", 20000); TripStore s = new TripStore(new File(d, "trips")); while (s.sync(pi, 5) || s.left() > 0) { }
        JSONObject t = new JSONObject(s.ask(null, "/api/trips", "")).getJSONArray("trips").getJSONObject(0); ok("the trip on the phone has them: " + t.optInt("fixes") + " seconds filled in", t.optInt("fixes") >= 9);
        new FileOutputStream(new File(d, "trips/" + t.getString("id") + ".csv.gz")).close(); s = new TripStore(new File(d, "trips")); s.again(); c[0].trips(o, "POST", "/api/trips/rename", "{\"id\":\"" + t.getString("id") + "\",\"name\":\"x\"}", 9000); s.sync(pi, 0);
        ok("a copy that broke off is noticed", s.left() == 1); s.sync(pi, 1); ok("and made again", s.left() == 0 && s.read(t.getString("id"), "csv").length > 1000);
        JSONObject v = new JSONObject(c[0].drive(o)); ok("the Drive screen's answer: " + v.toString().length() + " characters", v.getJSONArray("pages").length() == 6); System.out.println(v);
        System.out.println(c[0].update(o, null)); System.out.println(c[0].update(o, "{\"action\":\"start\",\"time\":1}")); System.exit(0);
    }
}
