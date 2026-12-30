package ca.rallyhud.remote;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The app's home and setup screens. They're drawn by a page inside the app (android/home.html), so they look like the
 * HUD's other pages and work without the Pi; this keeps that page told and does what's tapped there.
 */
public class MainActivity extends Activity {
    private WebView web;
    private int ticks;
    private boolean ready, wasUp, reached, missed, updates;
    private final Handler ui = new Handler();
    private final Runnable tick = new Runnable() { @Override public void run() { tell(); ui.postDelayed(this, 1500); } };
    private Hud hud() { return Hud.get(this); }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this); dress(this, web);
        web.getSettings().setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Taps(), "RallyHUD");
        web.setWebViewClient(new WebViewClient() {
            // only the app's own page may be in here: it can press the app's buttons
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView v, String u) { return true; }
        });
        web.loadUrl(Look.page(this, "home"));
    }
    /** full screen in the app's colour, clear of the status bar, the camera and the keyboard */
    static void dress(Activity a, WebView w) {
        w.setOverScrollMode(View.OVER_SCROLL_NEVER); paint(a, w);
        a.setContentView(w, new ViewGroup.LayoutParams(-1, -1));
        w.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() { @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets i) { ((View) v.getParent()).setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom()); return i; } });
    }
    /** the app's colour around the page; dark symbols in the bars on a light one (0x2010: LIGHT_STATUS_BAR, LIGHT_NAVIGATION_BAR) */
    private static void paint(Activity a, WebView w) {
        int b = Look.back(a); w.setBackgroundColor(b); a.getWindow().setStatusBarColor(b); a.getWindow().setNavigationBarColor(b); View d = a.getWindow().getDecorView(); d.setBackgroundColor(b);
        d.setSystemUiVisibility(Look.light(a) ? 0x2010 : 0);
    }
    /** what the page's buttons do. Called on another thread */
    private final class Taps {
        @JavascriptInterface public void act(final String what, final String value) { ui.post(new Runnable() { @Override public void run() { if (!isDestroyed()) tapped(what, value); } }); }
    }

    private void tapped(String what, final String value) {
        if ("ready".equals(what)) ready = true;
        else if ("page".equals(what)) { for (String p : HudClient.PAGES) if (p.equals(value)) go(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.setPage(o, value); } }); }
        else if ("hud".equals(what)) { if (value.equals("rally") || value.equals("eva")) go(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.setHud(o, value); } }); }
        else if ("look".equals(what) && value.isEmpty()) look();
        else if ("hear".equals(what)) go(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.hearVoice(o); } });
        else if ("voice".equals(what)) hud().voice.set(!hud().voice.on());
        else if ("routes".equals(what)) startActivity(new Intent(this, PageActivity.class));
        else if ("drive".equals(what)) startActivity(new Intent(this, DriveActivity.class));
        else if ("look".equals(what)) { Look.set(this, value); paint(this, web); }
        else if ("checkUpdate".equals(what)) { hud().updater.check(); hud().updater.look(); }
        else if ("startUpdate".equals(what)) hud().updater.act("start");
        else if ("reboot".equals(what)) hud().updater.act("reboot");
        else if ("getApp".equals(what)) open(new Intent(Intent.ACTION_VIEW, Uri.parse(hud().updater.apk())));
        else if ("updates".equals(what)) updates = value.length() > 0;
        else if ("live".equals(what)) startActivity(new Intent(this, LiveActivity.class));
        else if ("debug".equals(what)) startActivity(new Intent(this, DebugActivity.class));
        else if ("garage".equals(what)) startActivity(new Intent(this, GarageActivity.class));
        else if ("trips".equals(what)) startActivity(new Intent(this, TripsActivity.class));
        else if ("bt".equals(what)) { if (hud().bluetooth.allowed()) open(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS)); else requestPermissions(new String[] { "android.permission.BLUETOOTH_CONNECT" }, 2); }
        else if ("battery".equals(what)) { if (!open(new Intent("android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", Uri.parse("package:" + getPackageName())))) open(new Intent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS")); }
        else if ("location".equals(what)) { if (LocationService.wanted(this)) LocationService.stop(this); else share(); }
        else if ("maps".equals(what)) open(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"));
        else if ("appinfo".equals(what)) open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        else if ("copyLinks".equals(what)) report();
        else if ("copyMaps".equals(what)) copy(mapsReport());
        tell();
    }
    private boolean open(Intent i) { try { startActivity(i); return true; } catch (ActivityNotFoundException e) { return false; } }
    private void copy(String s) { ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("RallyHUD", "App " + mine() + ", HUD " + hud().client.hudVersion + ", " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + "\n" + s)); }

    /** both sides of the connection's history: the phone's, and the Pi's if it can be reached */
    private void report() {
        final String mine = (unlimited() ? "battery unrestricted" : "battery restricted") + "\nPHONE\n" + hud().bluetooth.history(), none = mine + "\n\nPI\nnot reachable now: copy again once it's connected";
        final String[] all = { none }; copy(none);
        hud().run(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { try { all[0] = mine + "\n\nPI\n" + new JSONObject(c.report(o)).getString("text"); } catch (JSONException e) { /* an older HUD */ } } },
            new Hud.Done() { @Override public void done(boolean ok) { copy(all[0]); } });
    }

    /* ---------- how things stand ---------- */
    private String mine() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return "?"; } }
    private boolean unlimited() { return ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName()); }
    private boolean mapsAllowed() { String l = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners"); return l != null && l.contains(getPackageName() + "/"); }
    private String mapsReport() {
        if (!mapsAllowed()) return "Not allowed yet.";
        if (!MapsListener.listening) return "Allowed, but Android hasn't started it. Switch RallyHUD off and on again in the notification access list.";
        if (MapsListener.at == 0) return "Listening. Google Maps hasn't shown any directions yet: start navigating, then look here.";
        return (System.currentTimeMillis() - MapsListener.at) / 1000 + " seconds ago Google Maps said: " + MapsListener.heard + "\nThe HUD read: " + (MapsListener.read.length() > 0 ? MapsListener.read : "nothing (not sent)");
    }
    private boolean mayLocate() { return checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED; }
    private boolean silent() { Tunnel t = hud().client.tunnel; return t != null && t.silent() > 8; }
    private static Object huds(String s) { try { return s.isEmpty() ? JSONObject.NULL : new JSONObject(s); } catch (JSONException e) { return JSONObject.NULL; } }
    private void tell() {
        if (!ready) return; if (updates) hud().updater.look();
        Hud h = hud(); boolean bt = h.overBluetooth(), up = bt || reached; String hv = h.client.hudVersion, av = h.client.appVersion;
        if (bt != wasUp) { wasUp = bt; missed = false; look(); }
        else if (missed && ++ticks % 4 == 0) look();                   // is it answering again?
        try {
            JSONObject trip = null; try { trip = new JSONObject(getSharedPreferences("rallyhud", 0).getString("tripDone", "")); } catch (JSONException e) { /* none yet */ }
            JSONObject s = new JSONObject().put("up", up).put("plain", h.client.plain).put("huds", huds(h.client.huds)).put("quiet", bt && (missed || silent())).put("over", bt ? "Bluetooth" : "Wi-Fi").put("page", h.client.page).put("app", mine()).put("hud", hv)
                .put("newer", HudClient.newer(av, mine()) ? av : "").put("older", av.length() > 0 && HudClient.newer(mine(), av)).put("voice", h.voice.on()).put("battery", unlimited()).put("trip", trip == null ? JSONObject.NULL : trip).put("garage", h.garage.summary(h.trips.drives(), new java.util.Date()))
                .put("update", h.updater.json()).put("looks", Look.id(this)).put("behind", new JSONObject().put("trips", h.trips.left()).put("seconds", h.fixes.size()))
                .put("bt", new JSONObject().put("allowed", h.bluetooth.allowed()).put("up", bt).put("paired", getSharedPreferences("rallyhud", 0).getString("hud", "").length() > 0).put("state", h.bluetooth.state).put("history", h.bluetooth.history()))
                .put("location", new JSONObject().put("wanted", LocationService.wanted(this)).put("allowed", mayLocate()).put("status", LocationService.status))
                .put("maps", new JSONObject().put("allowed", mapsAllowed()).put("report", mapsReport()));
            web.evaluateJavascript("show(" + s.toString().replace("\u2028", " ").replace("\u2029", " ") + ")", null);
        } catch (JSONException e) { /* can't happen */ }
    }

    /* ---------- the HUD and the phone's permissions ---------- */
    private void look() { go(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.refresh(o); } }); }
    private void go(Hud.Job job) { hud().tap(job, new Hud.Done() { @Override public void done(boolean ok) { reached = ok; missed = !ok; if (!isDestroyed()) tell(); } }); }
    private void share() {
        if (!mayLocate()) { requestPermissions(new String[] { "android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.POST_NOTIFICATIONS" }, 1); return; }
        LocationService.start(this);
    }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] answers) {
        if (code == 2) { LinkService.wake(this, 30); hud().bluetooth.hurry(); }
        else if (mayLocate()) share();
        else LocationService.status = "RallyHUD needs precise location. Allow it in the phone's Settings: Apps, RallyHUD, Permissions, Location.";
        tell();
    }
    @Override protected void onResume() {
        super.onResume();
        if (LocationService.wanted(this) && mayLocate()) LocationService.start(this);
        LinkService.wake(this, 30); hud().bluetooth.hurry();
        // after an update Android sometimes forgets to start the listener again: ask
        if (mapsAllowed() && !MapsListener.listening) try { android.service.notification.NotificationListenerService.class.getMethod("requestRebind", ComponentName.class).invoke(null, new ComponentName(this, MapsListener.class)); } catch (Exception e) { /* the setup screen says what to do */ }
        if (hud().garage.text() != null) GarageJob.plan(this);
        missed = false; tick.run(); look();
    }
    @Override protected void onPause() { ui.removeCallbacks(tick); super.onPause(); }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
