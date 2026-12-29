package ca.rallyhud.remote;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** The car's readings and tips, once a second, while this is on the screen (which it keeps on). The page is web/live.html. */
public class LiveActivity extends Activity {
    private WebView web;
    private boolean ready;
    private final Handler ui = new Handler();
    private final Runnable tick = new Runnable() { @Override public void run() {
        if (ready) Hud.get(LiveActivity.this).live(new Runnable() { @Override public void run() { show(); } });
        ui.postDelayed(this, 1000);
    } };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this); MainActivity.dress(this, web); web.getSettings().setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Object() { @JavascriptInterface public void ready() { ui.post(new Runnable() { @Override public void run() { ready = true; } }); } }, "RallyLive");
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return outside(r.getUrl()); }
            @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView v, String u) { return outside(Uri.parse(u)); }
        });
        web.loadUrl("file:///android_asset/live.html");
    }
    private boolean outside(Uri u) { if ("rallyhud".equals(u.getScheme())) finish(); return true; }
    private void show() {
        if (isDestroyed()) return; Hud h = Hud.get(this); org.json.JSONObject j = h.live;
        web.evaluateJavascript(j != null ? "live(" + j.toString().replace("\u2028", " ").replace("\u2029", " ") + ")" : "gone(" + (h.liveOld ? "'The HUD is older than this app. Run carhud update on the Pi.'" : "") + ")", null);
    }
    @Override protected void onResume() { super.onResume(); LinkService.wake(this, 30); Hud.get(this).bluetooth.hurry(); tick.run(); }
    @Override protected void onPause() { ui.removeCallbacks(tick); super.onPause(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
