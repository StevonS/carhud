package ca.rallyhud.remote;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;

/** The HUD's phone page (routes, saved routes, voice), with every byte going over Bluetooth. It only runs while it's on the screen. */
public class PageActivity extends Activity {
    private WebView web;
    private ServerSocket door;
    private ValueCallback<Uri[]> files;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this); web.setBackgroundColor(0xFF14202B); setContentView(web, new ViewGroup.LayoutParams(-1, -1));
        web.setOnApplyWindowInsetsListener(new android.view.View.OnApplyWindowInsetsListener() { @Override public android.view.WindowInsets onApplyWindowInsets(android.view.View v, android.view.WindowInsets i) { ((android.view.View) v.getParent()).setPadding(0, i.getSystemWindowInsetTop(), 0, i.getSystemWindowInsetBottom()); return i; } });
        WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) sorry(); }
            // (Android 24+, newer than the library this is built with, so no @Override) only the HUD's own pages in here; anything else goes to the browser
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return outside(r.getUrl()); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (files != null) files.onReceiveValue(null); files = done;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("*/*");
                try { startActivityForResult(i, 1); } catch (ActivityNotFoundException e) { files = null; return false; }
                return true;
            }
        });
        try {
            InetAddress me = InetAddress.getByName("127.0.0.1");
            try { door = new ServerSocket(8078, 20, me); } catch (IOException e) { door = new ServerSocket(0, 20, me); }        // the usual number keeps the page's memory of recent places
            open(door); go();
        } catch (IOException e) { sorry(); }
    }
    private boolean outside(Uri u) {
        if ("127.0.0.1".equals(u.getHost())) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* nothing opens it */ }
        return true;
    }
    private void go() { if (Hud.get(this).overBluetooth()) web.loadUrl("http://127.0.0.1:" + door.getLocalPort() + "/phone/?app=1"); else sorry(); }
    private void sorry() {
        web.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#14202b;color:#f3f6f8;font:18px sans-serif;padding:32px 20px'><h2>The HUD isn't connected</h2><p>This page comes from the Pi over Bluetooth. " + Hud.get(this).bluetooth.state + "</p><p>It opens by itself once it's connected.</p>", "text/html", "utf-8", null);
        web.postDelayed(new Runnable() { @Override public void run() { if (door == null || door.isClosed()) return; if (Hud.get(PageActivity.this).overBluetooth()) go(); else web.postDelayed(this, 2000); } }, 2000);
    }
    private void open(final ServerSocket d) {
        final Hud hud = Hud.get(this);
        new Thread("door") { @Override public void run() {
            while (!d.isClosed()) try {
                final Socket s = d.accept(); s.setTcpNoDelay(true);
                new Thread("visitor") { @Override public void run() {
                    try { Tunnel t = hud.client.tunnel; if (t == null) throw new IOException("no Bluetooth"); t.pipe(s.getInputStream(), s.getOutputStream(), s); } catch (IOException e) { /* closed below */ }
                    try { s.close(); } catch (IOException e) { /* closed */ }
                } }.start();
            } catch (IOException e) { /* closed */ }
        } }.start();
    }
    @Override protected void onActivityResult(int code, int result, Intent i) {
        if (files == null) return;
        files.onReceiveValue(result == RESULT_OK && i != null && i.getData() != null ? new Uri[] { i.getData() } : null); files = null;
    }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { try { if (door != null) door.close(); } catch (IOException e) { /* closed */ } web.destroy(); super.onDestroy(); }
}
