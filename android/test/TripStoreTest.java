package ca.rallyhud.remote;

import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.util.*;
import org.json.*;

/**
 * TripStoreTest HOST:PORT FOLDER            checks the phone's copies against a running HUD that has trips
 * TripStoreTest serve PORT HOST:PORT FOLDER  the app's Trips page for a browser on a computer: /trips.html, POST /ask, /away?on=1
 */
public class TripStoreTest {
    static boolean away; static int calls; static Set<String> asked = new TreeSet<>();
    static TripStore.Pi pi(String host) {
        final HudClient c = new HudClient(host);
        if (System.getenv("BT") != null) try { final Socket s = new Socket("127.0.0.1", Integer.parseInt(System.getenv("BT"))); c.tunnel = new Tunnel(s.getInputStream(), s.getOutputStream(), s); System.out.println("over Bluetooth"); } catch (IOException e) { throw new RuntimeException(e); } final HudClient.Opener o = u -> (HttpURLConnection) u.openConnection(Proxy.NO_PROXY);
        return (m, p, b, ms) -> { calls++; asked.add(p.replaceAll("\\?id=.*", "")); if (away) throw new IOException("away"); return c.trips(o, m, p, b, ms); };
    }
    static void ok(String what, boolean b) { System.out.println((b ? "ok      " : "FAILED  ") + what); if (!b) System.exit(1); }
    static JSONObject j(String s) throws JSONException { return new JSONObject(s); }

    public static void main(String[] a) throws Exception {
        if (a[0].equals("serve")) { serve(a); return; }
        File dir = new File(a[1]); TripStore s = new TripStore(dir); TripStore.Pi pi = pi(a[0]);
        int n = j(pi.call("GET", "/api/trips", null, 9000)).getJSONArray("trips").length();
        s.sync(pi, 1); ok("one trip a round while driving", s.left() == n - 1); while (s.left() > 0) s.sync(pi, 5);
        calls = 0; asked.clear(); s.sync(pi, 5); ok("nothing new: only a short question " + asked, calls == 1);
        s = new TripStore(dir); JSONArray l = j(s.ask(null, "/api/trips", "")).getJSONArray("trips"); ok("without the Pi, after a restart: all " + n + " trips", l.length() == n);
        String id = l.getJSONObject(0).getString("id"), gone = l.getJSONObject(1).getString("id");
        JSONObject d = j(s.ask(null, "/api/trips/get?id=" + id, "")), r = j(pi.call("GET", "/api/trips/get?id=" + id, null, 9000));
        ok("a trip: the same graphs and grades", d.getJSONObject("cols").toString().equals(r.getJSONObject("cols").toString()) && d.getJSONObject("grades").toString().equals(r.getJSONObject("grades").toString()));
        ok("the advice", j(s.ask(null, "/api/trips/care", "")).has("items"));
        ok("its spreadsheet, every second", new String(s.export(null, id, "csv"), "UTF-8").equals(pi.call("GET", "/api/trips/csv?id=" + id, null, 9000)));
        s.ask(null, "/api/trips/rename", "{\"id\":\"" + id + "\",\"name\":\"Hill climb\"}"); s.ask(null, "/api/trips/delete", "{\"id\":\"" + gone + "\"}");
        s = new TripStore(dir); ok("renamed and deleted without the Pi", j(s.ask(null, "/api/trips/get?id=" + id, "")).getJSONObject("summary").getString("name").equals("Hill climb") && j(s.ask(null, "/api/trips", "")).getJSONArray("trips").length() == n - 1);
        s.sync(pi, 5); String there = pi.call("GET", "/api/trips", null, 9000); ok("  and the Pi hears of it", there.contains("Hill climb") && !there.contains(gone) && j(s.ask(null, "/api/trips", "")).getJSONArray("trips").length() == n - 1);
        ok("a trip that isn't there: says so", j(s.ask(null, "/api/trips/get?id=nope", "")).has("error") && j(s.ask(null, "/api/trips/get?id=../x", "")).has("error"));
        System.out.println("driving..."); long t = System.currentTimeMillis(); JSONObject now = null;
        while (System.currentTimeMillis() - t < 60000) { s.sync(pi, 0); now = j(s.ask(pi, "/api/trips", "")).optJSONObject("now"); if (now != null && now.optInt("dist") > 330) break; Thread.sleep(1000); }
        if (now == null) { System.out.println("(no trip is being driven: the rest is skipped)"); return; }
        String live = now.getString("id"); JSONObject g = j(s.ask(null, "/api/trips/get?id=" + live, ""));
        ok("the power goes: the trip so far is on the phone, " + g.getJSONObject("summary").getInt("dist") + " m", g.getBoolean("part") && j(s.ask(null, "/api/trips", "")).getJSONArray("trips").length() == n);
        pi.call("POST", "/api/trips/end", "{}", 20000); while (true) { s.sync(pi, 5); if (s.left() == 0 && !j(s.ask(null, "/api/trips/get?id=" + live, "")).optBoolean("part")) break; Thread.sleep(500); }
        ok("and the whole trip replaces it", new String(s.export(null, live, "csv"), "UTF-8").length() > 1000 && j(s.ask(null, "/api/trips", "")).getJSONArray("trips").length() == n);
        long size = 0; for (File f : dir.listFiles()) { size += f.length(); ok(f.getName() + " is complete", !f.getName().endsWith(".part")); } System.out.println(n + " trips take " + size / 1024 + " KB");
    }
    static void serve(String[] a) throws Exception {
        final TripStore s = new TripStore(new File(a[3])); final TripStore.Pi pi = pi(a[2]); HttpServer h = HttpServer.create(new InetSocketAddress("127.0.0.1", Integer.parseInt(a[1])), 0);
        h.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        h.createContext("/", x -> {
            byte[] b; String p = x.getRequestURI().toString();
            if (p.startsWith("/away")) { away = p.endsWith("1"); b = new byte[0]; }
            else if (p.startsWith("/sync")) { try { s.sync(pi, 50); b = ("left " + s.left()).getBytes(); } catch (IOException e) { b = String.valueOf(e).getBytes(); } }
            else if (p.startsWith("/ask?")) b = s.ask(away ? null : pi, URLDecoder.decode(p.substring(5), "UTF-8"), new String(x.getRequestBody().readAllBytes(), "UTF-8")).getBytes("UTF-8");
            else b = java.nio.file.Files.readAllBytes(new File("/tmp/e2e/assets" + x.getRequestURI().getPath()).toPath());
            x.getResponseHeaders().set("content-type", p.contains(".html") ? "text/html" : "text/plain; charset=utf-8"); x.sendResponseHeaders(200, b.length == 0 ? -1 : b.length); if (b.length > 0) x.getResponseBody().write(b); x.close();
        }); h.start();
    }
}
