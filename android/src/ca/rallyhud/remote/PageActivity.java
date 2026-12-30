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

/** The HUD's phone page (routes, saved routes, voice), with every byte going over Bluetooth, or Wi-Fi when that's down. It only runs while it's on the screen. */
public class PageActivity extends Activity {
    private WebView web;
    private ServerSocket door;
    private ValueCallback<Uri[]> files;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this); MainActivity.dress(this, web);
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
        if ("rallyhud".equals(u.getScheme())) { finish(); return true; }                 // the page's own back arrow
        if ("127.0.0.1".equals(u.getHost())) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* nothing opens it */ }
        return true;
    }
    private boolean sorry;
    private static String hex(int c) { return String.format("#%06x", c & 0xFFFFFF); }
    /** opens the page once the Pi can be reached, over Bluetooth or else over Wi-Fi: the same two ways the home screen has */
    private void go() {
        final Hud hud = Hud.get(this);
        new Thread("find") { @Override public void run() {
            boolean ok = hud.overBluetooth();
            if (!ok) { Socket s = hud.overWifi(); ok = s != null; if (ok) try { s.close(); } catch (IOException e) { /* closed */ } }
            final boolean there = ok;
            runOnUiThread(new Runnable() { @Override public void run() {
                if (isDestroyed() || door == null || door.isClosed()) return;
                if (!there) { sorry(); return; }
                sorry = false; web.loadUrl("http://127.0.0.1:" + door.getLocalPort() + "/phone/?app=1&look=" + Look.id(PageActivity.this));
            } });
        } }.start();
    }
    private void sorry() {
        if (!sorry) web.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:" + hex(Look.back(this)) + ";color:" + (Look.light(this) ? "#14202b" : "#f3f6f8") + ";font:17px/1.5 sans-serif;margin:0;padding:18px 20px'><a href='rallyhud:back' style='opacity:.75;text-decoration:none;display:inline-block;padding:12px 0'>Back</a><h2 style='font-size:26px;line-height:1.2;margin:14px 0 10px'>The HUD isn't connected</h2><p style='opacity:.75;margin:0 0 12px'>This page comes from the Pi, so the car has to be on. It opens by itself once it's connected.</p><p style='opacity:.75;margin:0'>" + android.text.Html.escapeHtml(Hud.get(this).bluetooth.state) + "</p>", "text/html", "utf-8", null);
        sorry = true;
        web.postDelayed(new Runnable() { @Override public void run() { if (door != null && !door.isClosed()) go(); } }, 2000);
    }
    private void open(final ServerSocket d) {
        final Hud hud = Hud.get(this);
        new Thread("door") { @Override public void run() {
            while (!d.isClosed()) try {
                final Socket s = d.accept(); s.setTcpNoDelay(true);
                new Thread("visitor") { @Override public void run() {
                    try {
                        Tunnel t = hud.client.tunnel;
                        if (t != null && t.alive()) t.pipe(s.getInputStream(), s.getOutputStream(), s);
                        else { Socket w = hud.overWifi(); if (w != null) relay(s, w); }
                    } catch (IOException e) { /* closed below */ }
                    try { s.close(); } catch (IOException e) { /* closed */ }
                } }.start();
            } catch (IOException e) { /* closed */ }
        } }.start();
    }
    /** passes everything on, both ways, until one side ends it */
    private static void relay(final Socket a, final Socket b) throws IOException {
        Thread back = new Thread("back") { @Override public void run() { try { copy(b, a); } catch (IOException e) { /* closed */ } try { a.close(); } catch (IOException e) { /* closed */ } } }; back.setDaemon(true); back.start();
        try { copy(a, b); } finally { b.close(); }
    }
    private static void copy(Socket a, Socket b) throws IOException { byte[] x = new byte[8192]; for (int n; (n = a.getInputStream().read(x)) > 0; ) b.getOutputStream().write(x, 0, n); }
    @Override protected void onActivityResult(int code, int result, Intent i) {
        if (files == null) return;
        files.onReceiveValue(result == RESULT_OK && i != null && i.getData() != null ? new Uri[] { i.getData() } : null); files = null;
    }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { try { if (door != null) door.close(); } catch (IOException e) { /* closed */ } web.destroy(); super.onDestroy(); }
}
