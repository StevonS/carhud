package ca.rallyhud.remote;

import android.content.Context;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/** Looks on GitHub for a newer version, when asked, and has the Pi update itself through this phone's mobile data. Nothing here starts by itself. */
final class Updater {
    private static final String FROM = "https://raw.githubusercontent.com/StevonS/carhud/";
    private final Context c; private final Hud hud;
    private final ExecutorService web = Executors.newSingleThreadExecutor(), pi = Executors.newSingleThreadExecutor();
    private volatile String branch, hudNew = "", appNew = "", news = "", error = "";
    private volatile boolean checking, asking; private volatile long asked, busyUntil;
    private volatile JSONObject state;

    Updater(Context c, Hud hud) {
        this.c = c; this.hud = hud; branch = c.getSharedPreferences("rallyhud", 0).getString("branch", "rally");
        final Context x = c; Tunnel.internet = new Tunnel.Dialer() { @Override public java.net.Socket dial(String host, int port) throws IOException { return Net.dial(x, host, port); } };
    }
    String apk() { return "https://github.com/StevonS/carhud/raw/" + branch + "/web/phone/rallyhud-remote.apk"; }
    void check() {
        if (checking) return; checking = true; error = "";
        web.execute(new Runnable() { @Override public void run() {
            try {
                String at = FROM + branch + "/", h = Net.get(c, at + "VERSION", 100).trim(), a = Net.get(c, at + "web/phone/app-version.txt", 100).trim(), n = Net.get(c, at + "CHANGELOG.md", 9000);
                if (!h.matches("[\\d.]{1,20}") || !a.matches("[\\d.]{1,20}")) throw new IOException("GitHub's answer made no sense"); hudNew = h; appNew = a; news = n;
            } catch (IOException e) { error = "Couldn't look for updates: " + e.getMessage() + "."; } finally { checking = false; if (!busy()) Net.rest(c); }
        } });
    }
    boolean busy() { JSONObject s = state; String t = s == null ? "" : s.optString("state"); return android.os.SystemClock.elapsedRealtime() < busyUntil && (t.equals("fetching") || t.equals("installing")); }
    /** how the Pi is getting on; asks at most every 3 seconds */
    void look() {
        long t = android.os.SystemClock.elapsedRealtime(); if (asking || t - asked < 3000 || !hud.reachable()) return; asking = true; asked = t;
        pi.execute(new Runnable() { @Override public void run() {
            boolean was = busy();
            try {
                JSONObject s = new JSONObject(hud.client.update(hud, null)); state = s; String b = s.optString("branch"); if (b.matches("[\\w./-]{1,40}") && !b.equals(branch)) { branch = b; hudNew = appNew = ""; c.getSharedPreferences("rallyhud", 0).edit().putString("branch", b).apply(); }
                if (was && !busy()) { Net.rest(c); hud.tap(new Hud.Job() { @Override public void run(HudClient k, HudClient.Opener o) throws IOException { k.refresh(o); } }, new Hud.Done() { @Override public void done(boolean ok) { } }); }
            } catch (IOException e) { String m = String.valueOf(e.getMessage()); if (m.endsWith("403") || m.endsWith("404")) state = old(); } catch (JSONException e) { state = old(); } finally { asking = false; }
        } });
    }
    private static JSONObject old() { try { return new JSONObject().put("state", "old"); } catch (JSONException e) { return new JSONObject(); } }
    void act(final String what) {
        if (!hud.overBluetooth()) { error = "Connect to the HUD over Bluetooth first."; return; }
        error = ""; LinkService.wake(c, 20);
        pi.execute(new Runnable() { @Override public void run() {
            try {
                JSONObject s = new JSONObject(hud.client.update(hud, new JSONObject().put("action", what).put("time", System.currentTimeMillis()).put("via", "phone").toString()));
                if (s.has("error")) error = s.getString("error"); else if (what.equals("start")) { busyUntil = android.os.SystemClock.elapsedRealtime() + 30 * 60000L; state = s; } asked = 0;
            } catch (IOException e) { error = "The HUD didn't answer. Try again."; } catch (JSONException e) { error = "The HUD's answer made no sense."; }
        } });
    }
    JSONObject json() throws JSONException {
        return new JSONObject().put("checking", checking).put("hud", hudNew).put("app", appNew).put("news", news).put("error", error).put("pi", state == null ? JSONObject.NULL : state).put("busy", busy());
    }
}
