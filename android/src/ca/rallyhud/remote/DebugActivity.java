package ca.rallyhud.remote;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.os.Bundle;
import android.os.Handler;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A terminal on the Pi, over Bluetooth. The Pi's own ssh server asks for the password; nothing typed here is kept. The page is android/debug.html. */
public class DebugActivity extends Activity {
    private WebView web;
    private final Handler ui = new Handler();
    private final ExecutorService keys = Executors.newSingleThreadExecutor();
    private Tunnel line; private int id;                            // both only on `keys`
    private volatile int turn;                                      // which terminal: what an earlier one still says doesn't count
    private final ByteArrayOutputStream out = new ByteArrayOutputStream(); private boolean due;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this); MainActivity.dress(this, web); web.getSettings().setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Pi(), "RallyDebug");
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView v, String u) { return true; }
        });
        web.loadUrl(Look.page(this, "debug"));
    }
    private void js(final String s) { ui.post(new Runnable() { @Override public void run() { if (!isDestroyed()) web.evaluateJavascript(s, null); } }); }
    /** what the Pi writes, a few times a second at most */
    private void show(byte[] b) {
        synchronized (out) { out.write(b, 0, b.length); if (due) return; due = true; }
        ui.postDelayed(new Runnable() { @Override public void run() { byte[] a; synchronized (out) { a = out.toByteArray(); out.reset(); due = false; } if (!isDestroyed()) web.evaluateJavascript("got('" + Base64.encodeToString(a, Base64.NO_WRAP) + "')", null); } }, 40);
    }
    private void over(final String why) { ui.postDelayed(new Runnable() { @Override public void run() { js("ended(" + org.json.JSONObject.quote(why) + ")"); } }, 80); }
    private void hang() { turn++; if (line != null) try { line.hang(id); } catch (IOException e) { /* gone */ } line = null; }
    private void on(final Runnable r) { try { keys.execute(r); } catch (java.util.concurrent.RejectedExecutionException e) { /* closing */ } }

    private final class Pi {
        @JavascriptInterface public void open(final int cols, final int rows) { on(new Runnable() { @Override public void run() {
            hang(); final int mine = turn; HudClient c = Hud.get(DebugActivity.this).client; Tunnel t = c.tunnel;
            if (t == null || !t.alive()) { over("The HUD isn't on Bluetooth. This page needs that: turn the Pi on and stay close to it."); return; }
            if (c.hudVersion.isEmpty()) try { c.refresh(Hud.get(DebugActivity.this)); } catch (IOException e) { /* below */ }
            if (HudClient.newer("1.22.0", c.hudVersion.isEmpty() ? "0" : c.hudVersion)) { over(c.hudVersion.isEmpty() ? "The HUD didn't answer. Try again." : "HUD " + c.hudVersion + " doesn't have this yet. Update it to 1.22.0 or later first."); return; }
            try {
                id = t.shell(cols, rows, new OutputStream() {
                    @Override public void write(int b) { write(new byte[] { (byte) b }); }
                    @Override public void write(byte[] b) { if (mine == turn) show(b); }
                }, new Closeable() { @Override public void close() { if (mine == turn) over("Disconnected."); } });
                line = t;
            } catch (IOException e) { over("It didn't open: " + e.getMessage()); }
        } }); }
        @JavascriptInterface public void type(final String b64) { on(new Runnable() { @Override public void run() { if (line != null) try { line.type(id, Base64.decode(b64, 0)); } catch (IOException e) { /* ended() follows */ } } }); }
        @JavascriptInterface public void size(final int cols, final int rows) { on(new Runnable() { @Override public void run() { if (line != null) try { line.size(id, cols, rows); } catch (IOException e) { /* same */ } } }); }
        @JavascriptInterface public void copy(final String s) { ui.post(new Runnable() { @Override public void run() { ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("RallyHUD", s)); Toast.makeText(DebugActivity.this, "Copied", Toast.LENGTH_SHORT).show(); } }); }
        @JavascriptInterface public void close() { ui.post(new Runnable() { @Override public void run() { finish(); } }); }
    }
    @Override protected void onResume() { super.onResume(); LinkService.wake(this, 30); Hud.get(this).bluetooth.hurry(); }
    @Override protected void onDestroy() { on(new Runnable() { @Override public void run() { hang(); } }); keys.shutdown(); web.destroy(); super.onDestroy(); }
}
