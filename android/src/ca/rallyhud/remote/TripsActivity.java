package ca.rallyhud.remote;

import android.app.Activity;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The Trips page, inside the app and fed from the phone's own copies (TripStore): it works with the Pi switched off. */
public class TripsActivity extends Activity {
    private WebView web;
    private final Handler ui = new Handler();
    private final ExecutorService desk = Executors.newFixedThreadPool(2);
    private final Runnable tick = new Runnable() { @Override public void run() { Hud.get(TripsActivity.this).syncTrips(2); ui.postDelayed(this, 5000); } };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this); MainActivity.dress(this, web); web.getSettings().setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Desk(), "RallyTrips"); web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return outside(r.getUrl()); }
            @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView v, String u) { return outside(Uri.parse(u)); }
        });
        web.loadUrl("file:///android_asset/trips.html");
    }
    /** nothing else opens in here: this page can read and delete the trips */
    private boolean outside(Uri u) { if ("rallyhud".equals(u.getScheme())) finish(); return true; }

    private final class Desk {
        @JavascriptInterface public void ask(final int n, final String path, final String body) {
            desk.execute(new Runnable() { @Override public void run() {
                Hud h = Hud.get(TripsActivity.this); String r;
                try { r = h.trips.ask(h.pi(), path, body); } catch (RuntimeException e) { r = "{\"error\":\"Something went wrong with this trip.\"}"; }
                final String s = "answer(" + n + "," + r.replace("\u2028", " ").replace("\u2029", " ") + ")";
                ui.post(new Runnable() { @Override public void run() { if (!isDestroyed()) web.evaluateJavascript(s, null); } });
            } });
        }
        @JavascriptInterface public void save(final String id, final String kind) { if ("csv".equals(kind) || "gpx".equals(kind)) desk.execute(new Runnable() { @Override public void run() { TripsActivity.this.save(id, kind); } }); }
    }
    /** into the phone's Downloads (Android 10 and later let an app do that without asking) */
    private void save(String id, String kind) {
        if (Build.VERSION.SDK_INT < 29) { say("Saving files needs Android 10 or later. Open http://carhud.local/trips on a computer instead."); return; }
        Hud h = Hud.get(this); String name = "trip-" + id + "." + kind; Uri to = null;
        try {
            byte[] b = h.trips.export(h.pi(), id, kind); android.content.ContentValues v = new android.content.ContentValues();
            v.put("_display_name", name); v.put("mime_type", "csv".equals(kind) ? "text/csv" : "application/gpx+xml"); v.put("is_pending", 1);
            to = getContentResolver().insert(Uri.parse("content://media/external/downloads"), v); if (to == null) throw new IOException("no Downloads folder");
            OutputStream o = getContentResolver().openOutputStream(to); try { o.write(b); } finally { o.close(); }
            v.clear(); v.put("is_pending", 0); getContentResolver().update(to, v, null, null); say("Saved in Downloads: " + name);
        } catch (Exception e) { if (to != null) getContentResolver().delete(to, null, null); say("Couldn't save it: " + e.getMessage()); }
    }
    private void say(final String s) { ui.post(new Runnable() { @Override public void run() { Toast.makeText(TripsActivity.this, s, Toast.LENGTH_LONG).show(); } }); }
    @Override protected void onResume() { super.onResume(); LinkService.wake(this, 30); tick.run(); }
    @Override protected void onPause() { ui.removeCallbacks(tick); super.onPause(); }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { desk.shutdown(); web.destroy(); super.onDestroy(); }
}
