package ca.rallyhud.remote;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The phone itself as a screen for driving, in a holder, for a car without Android Auto: speed, the next turn, the
 * co-driver's notes, warnings, and the HUD's pages. Without the HUD it still shows the phone's own speed and Google Maps' next turn.
 */
public class DriveActivity extends Activity implements LocationListener {
    private WebView web;
    private boolean ready;
    private double speed = -1; private long fixed;
    private volatile JSONObject now; private volatile boolean old;
    private final java.util.concurrent.atomic.AtomicBoolean asking = new java.util.concurrent.atomic.AtomicBoolean();
    private final java.util.concurrent.ExecutorService eyes = java.util.concurrent.Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler();
    private final Runnable tick = new Runnable() { @Override public void run() { if (ready) ask(); ui.postDelayed(this, 700); } };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this); MainActivity.dress(this, web); web.getSettings().setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Object() { @JavascriptInterface public void act(final String what, final String value) { ui.post(new Runnable() { @Override public void run() { if (!isDestroyed()) tapped(what, value); } }); } }, "RallyDrive");
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView v, String u) { return true; }
        });
        web.loadUrl(Look.page(this, "drive"));
    }
    private void tapped(String what, final String value) {
        final Hud h = Hud.get(this);
        if ("ready".equals(what)) ready = true;
        else if ("close".equals(what)) finish();
        else if ("voice".equals(what)) { h.voice.set(!h.voice.on()); show(); }
        else if ("turn".equals(what)) h.tap(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.turn(o, "-1".equals(value) ? -1 : 1); } }, new Hud.Done() { @Override public void done(boolean ok) { ask(); } });
    }
    private void ask() {
        if (!asking.compareAndSet(false, true)) return; final Hud h = Hud.get(this);
        eyes.execute(new Runnable() { @Override public void run() {
            try { if (!h.reachable()) throw new IOException("away"); now = new JSONObject(h.client.drive(h)); old = false; } catch (IOException e) { now = null; String m = String.valueOf(e.getMessage()); old = m.endsWith("403") || m.endsWith("404"); } catch (JSONException e) { now = null; } finally { asking.set(false); }
            ui.post(new Runnable() { @Override public void run() { show(); } });
        } });
    }
    private void show() {
        if (isDestroyed() || !ready) return; JSONObject n = now;
        try {
            String[] m = MapsListener.turn; boolean fresh = android.os.SystemClock.elapsedRealtime() - fixed < 5000;
            JSONObject p = new JSONObject().put("speed", fresh && speed >= 0 ? Math.round(speed) : JSONObject.NULL).put("voice", Hud.get(this).voice.on()).put("old", old).put("located", may()).put("maps", m == null ? JSONObject.NULL : new JSONObject().put("title", m[0]).put("text", m[1]).put("icon", m[2]));
            web.evaluateJavascript(("drive(" + (n == null ? "null" : n.toString()) + "," + p + ")").replace("\u2028", " ").replace("\u2029", " "), null);
        } catch (JSONException e) { /* can't happen */ }
    }
    private boolean may() { return checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED; }
    @Override public void onLocationChanged(Location l) { if (l.hasSpeed()) { speed = l.getSpeed() * 3.6; fixed = android.os.SystemClock.elapsedRealtime(); } }
    @Override public void onStatusChanged(String p, int s, Bundle b) { }
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }
    @Override protected void onResume() {
        super.onResume(); LinkService.wake(this, 30); Hud.get(this).bluetooth.hurry(); tick.run();
        if (may()) try { ((LocationManager) getSystemService(LOCATION_SERVICE)).requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this); } catch (RuntimeException e) { /* no GPS: the HUD's speed then */ }
        else requestPermissions(new String[] { "android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION" }, 1);
    }
    @Override protected void onPause() { ui.removeCallbacks(tick); try { ((LocationManager) getSystemService(LOCATION_SERVICE)).removeUpdates(this); } catch (RuntimeException e) { /* never started */ } super.onPause(); }
    @Override protected void onDestroy() { eyes.shutdown(); web.destroy(); super.onDestroy(); }
}
