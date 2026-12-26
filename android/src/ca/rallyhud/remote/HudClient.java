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
    private String good;
    public volatile String page = "";
    public volatile boolean voice = true;

    public HudClient(String... hosts) { this.hosts = hosts; }

    public static String nameOf(String page) { for (int i = 0; i < PAGES.length; i++) if (PAGES[i].equals(page)) return NAMES[i]; return ""; }

    public void refresh(Opener o) throws IOException {
        String s = call(o, "GET", "/api/rally", null);
        String p = find(s, "\"page\":\"([a-z]+)\""), v = find(s, "\"voice\":(true|false)");
        if (p != null) page = p;
        if (v != null) voice = v.equals("true");
    }
    public void setPage(Opener o, String p) throws IOException { page(o, "{\"page\":\"" + p + "\"}"); }
    public void turn(Opener o, int by) throws IOException { page(o, "{\"by\":" + by + "}"); }
    private void page(Opener o, String body) throws IOException { String p = find(call(o, "POST", "/api/rally/page", body), "\"page\":\"([a-z]+)\""); if (p != null) page = p; }
    public void setVoice(Opener o, boolean on) throws IOException { call(o, "POST", "/api/setting", "{\"key\":\"voice\",\"value\":" + on + "}"); voice = on; }
    public void resetTimer(Opener o) throws IOException { call(o, "POST", "/api/rally/timer/reset", "{}"); }
    public void hearVoice(Opener o) throws IOException { call(o, "POST", "/api/rally/say", "{}"); }

    private static String find(String s, String re) { Matcher m = Pattern.compile(re).matcher(s); return m.find() ? m.group(1) : null; }

    /** the address that worked last time first, then the others */
    private synchronized String call(Opener o, String method, String path, String body) throws IOException {
        IOException last = null;
        if (good != null) try { return one(o, good, method, path, body); } catch (IOException e) { last = e; good = null; }
        for (String h : hosts) try { String r = one(o, h, method, path, body); good = h; return r; } catch (IOException e) { last = e; }
        throw last == null ? new IOException("no address") : last;
    }
    private String one(Opener o, String host, String method, String path, String body) throws IOException {
        HttpURLConnection c = o.open(new URL("http://" + host + path));
        try {
            c.setConnectTimeout(2500); c.setReadTimeout(3000); c.setRequestMethod(method);
            if (body != null) { byte[] b = body.getBytes("UTF-8"); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); c.setFixedLengthStreamingMode(b.length); c.getOutputStream().write(b); }
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("the HUD answered " + code);
            InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally { c.disconnect(); }
    }
}
