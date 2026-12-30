package ca.rallyhud.remote;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Talks to the Pi. Plain Java, so test/HudClientTest.java can run it against a real server on a laptop. */
public class HudClient {
    /** how to open an address: on the phone this goes through the Wi-Fi even when it has no internet */
    public interface Opener { HttpURLConnection open(URL u) throws IOException; }

    public static final String[] PAGES = { "map", "codriver", "engine", "timer", "grip", "night" };
    public static final String[] NAMES = { "Map", "Co-driver", "Engine", "Timer", "G-force", "Night" };

    private final String[] hosts;
    private volatile String good;
    public volatile String page = "";
    public volatile boolean voice = true;
    /** the Evangelion HUD: it changes its screens by itself and has no co-driver */
    public volatile boolean plain;
    /** the HUDs that this Pi can show, as the Pi says it: {"hud":chosen,"shown":on the screen,"huds":[{id,name,ready}],"error":...}; empty: an older one, that only has its own */
    public volatile String huds = "";
    /** the HUD's own version, and the app version that goes with it */
    public volatile String hudVersion = "", appVersion = "";
    /** is `a` newer than `b`? 3.10 is newer than 3.9 */
    public static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        try { for (int i = 0; i < Math.max(x.length, y.length); i++) { int p = i < x.length ? Integer.parseInt(x[i]) : 0, q = i < y.length ? Integer.parseInt(y[i]) : 0; if (p != q) return p > q; } } catch (NumberFormatException e) { /* not a version */ }
        return false;
    }

    /** the Bluetooth line, when it's up: goes before Wi-Fi, which wireless Android Auto needs for itself */
    public volatile Tunnel tunnel;
    private Tunnel line() { Tunnel t = tunnel; return t != null && t.alive() ? t : null; }

    public HudClient(String... hosts) { this.hosts = hosts; }

    public static String nameOf(String page) { for (int i = 0; i < PAGES.length; i++) if (PAGES[i].equals(page)) return NAMES[i]; return ""; }

    /** the Pi's side of why the connection dropped, as JSON */
    public String report(Opener o) throws IOException { return call(o, "GET", "/api/phone/report", null); }
    public void refresh(Opener o) throws IOException {
        String s = call(o, "GET", "/api/rally", null);
        String p = find(s, "\"page\":\"([a-z]+)\""), v = find(s, "\"voice\":(true|false)");
        String hv = find(s, "\"hudVersion\":\"([\\d.]+)\""), av = find(s, "\"appVersion\":\"([\\d.]+)\"");
        plain = s.contains("\"pages\":[]"); String k = find(s, "\"pick\":(\\{\"hud\":.*?\\],\"error\":\"(?:[^\"\\\\]|\\\\.)*\"\\})"); huds = k == null ? "" : k;
        if (hv != null) hudVersion = hv;
        if (av != null) appVersion = av;
        if (p != null) page = p;
        if (v != null) voice = v.equals("true");
    }
    /** rally or eva. The Pi answers at once or after 4 seconds, when the other one still has to start */
    public void setHud(Opener o, String hud) throws IOException { huds = call(o, "POST", "/api/hud", "{\"hud\":\"" + hud + "\"}"); plain = huds.contains("\"hud\":\"eva\""); if (!plain) { String p = page; refresh(o); if (page.isEmpty()) page = p; } }
    public void setPage(Opener o, String p) throws IOException { page(o, "{\"page\":\"" + p + "\"}"); }
    public void turn(Opener o, int by) throws IOException { page(o, "{\"by\":" + by + "}"); }
    private void page(Opener o, String body) throws IOException { String p = find(call(o, "POST", "/api/rally/page", body), "\"page\":\"([a-z]+)\""); if (p != null) page = p; }
    public void setVoice(Opener o, boolean on) throws IOException { call(o, "POST", "/api/setting", "{\"key\":\"voice\",\"value\":" + on + "}"); voice = on; }
    public void resetTimer(Opener o) throws IOException { call(o, "POST", "/api/rally/timer/reset", "{}"); }
    public void hearVoice(Opener o) throws IOException { call(o, "POST", "/api/rally/say", "{}"); }

    /** a position; the answer may ask for the roads around it: {"url":..., "data":...} */
    public String gps(Opener o, String json) throws IOException { Tunnel t = line(); return t != null ? t.call("POST", "/api/phone/gps", json, 4000) : wifi(o, "POST", "/api/phone/gps", json); }
    public void roads(Opener o, String json) throws IOException { call(o, "POST", "/api/phone/roads", json); }

    /** Google Maps' notification, already as JSON; null = it stopped navigating */
    /** the trip so far or the last one, with its grades, as JSON */
    public String trip(Opener o) throws IOException { return call(o, "GET", "/api/trips/report", null); }
    /** the car right now: readings and tips, as JSON */
    public String live(Opener o) throws IOException { Tunnel t = line(); return t != null ? t.call("GET", "/api/live", null, 6000) : wifi(o, "GET", "/api/live", null); }
    /** what the Drive screen shows, as JSON */
    public String drive(Opener o) throws IOException { Tunnel t = line(); return t != null ? t.call("GET", "/api/drive", null, 3000) : wifi(o, "GET", "/api/drive", null); }
    /** how an update is getting on, or (with a body) starts one */
    public String update(Opener o, String body) throws IOException { Tunnel t = line(); return t != null ? t.call(body == null ? "GET" : "POST", "/api/phone/update", body, body == null ? 5000 : 25000) : wifi(o, body == null ? "GET" : "POST", "/api/phone/update", body); }
    /** the recorded trips, for TripStore */
    public String trips(Opener o, String method, String path, String body, int ms) throws IOException { Tunnel t = line(); return t != null ? t.call(method, path, body, ms) : wifi(o, method, path, body); }
    public String maps(Opener o, String json) throws IOException { return call(o, "POST", "/api/phone/gmaps", json == null ? "{\"end\":true}" : json); }

    /** one spoken call: 16-bit mono sound */
    public interface Ear { void hear(boolean urgent, int rate, byte[] pcm); void open(); }
    /** listens to the co-driver until the connection drops */
    public void listen(Opener o, Ear ear) throws IOException {
        Tunnel t = line();
        if (t != null) { ear.open(); t.listen(ear); return; }
        refresh(o);                                                  // finds the address that works
        String h = good; if (h == null) throw new IOException("no address");
        HttpURLConnection c = o.open(new URL("http://" + h + "/api/rally/calls"));
        try {
            c.setConnectTimeout(2500); c.setReadTimeout(12000);
            if (c.getResponseCode() != 200) throw new IOException("the HUD is too old for this app: carhud update");
            java.io.DataInputStream in = new java.io.DataInputStream(new java.io.BufferedInputStream(c.getInputStream(), 65536));
            ear.open();
            while (true) {
                boolean urgent = in.readInt() == 1; int rate = in.readInt(), n = in.readInt();
                if (n < 0 || n > 4000000) throw new IOException("lost the thread");
                if (n == 0) continue;
                byte[] b = new byte[n]; in.readFully(b); ear.hear(urgent, rate, b);
            }
        } finally { c.disconnect(); }
    }
    public static String quote(CharSequence s) {
        if (s == null) return "\"\"";
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) { char ch = s.charAt(i); if (ch == '"' || ch == '\\') b.append('\\').append(ch); else if (ch < 32 || ch > 126) b.append(String.format("\\u%04x", (int) ch)); else b.append(ch); }
        return b.append('"').toString();
    }

    private static String find(String s, String re) { Matcher m = Pattern.compile(re).matcher(s); return m.find() ? m.group(1) : null; }

    /** the address that worked last time first, then the others */
    private String call(Opener o, String method, String path, String body) throws IOException {
        Tunnel t = line();
        return t != null ? t.call(method, path, body, body != null && body.length() > 100000 ? 90000 : 8000) : wifi(o, method, path, body);
    }
    /* With wireless Android Auto the phone is on the car's own Wi-Fi, where there's no Pi. Finding that out takes seconds, and
     * everyone who asks meanwhile would queue up behind it, also after Bluetooth is back. So: not again for a while */
    private volatile long nowhere;
    public void wifiAgain() { nowhere = 0; }
    private String wifi(Opener o, String method, String path, String body) throws IOException {
        if (nowhere != 0 && System.nanoTime() - nowhere < 15000000000L) throw new IOException("the HUD isn't on this Wi-Fi");
        synchronized (this) {
            Tunnel t = line(); if (t != null) return t.call(method, path, body, 8000);
            if (nowhere != 0 && System.nanoTime() - nowhere < 15000000000L) throw new IOException("the HUD isn't on this Wi-Fi");
            return search(o, method, path, body);
        }
    }
    private String search(Opener o, String method, String path, String body) throws IOException {
        IOException last = null;
        if (good != null) try { return one(o, good, method, path, body); } catch (IOException e) { last = e; good = null; }
        for (String h : hosts) try { String r = one(o, h, method, path, body); good = h; return r; } catch (IOException e) { last = e; }
        if (last == null || !String.valueOf(last.getMessage()).startsWith("the HUD answered")) nowhere = System.nanoTime();
        throw last == null ? new IOException("no address") : last;
    }
    private String one(Opener o, String host, String method, String path, String body) throws IOException {
        HttpURLConnection c = o.open(new URL("http://" + host + path));
        try {
            c.setConnectTimeout(2500); c.setReadTimeout(body != null && body.length() > 100000 || path.startsWith("/api/trips/") || path.equals("/api/phone/track") ? 20000 : 3000); c.setRequestMethod(method);
            if (body != null) { byte[] b = body.getBytes("UTF-8"); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); c.setFixedLengthStreamingMode(b.length); c.getOutputStream().write(b); }
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("the HUD answered " + code);
            InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally { c.disconnect(); }
    }
}
