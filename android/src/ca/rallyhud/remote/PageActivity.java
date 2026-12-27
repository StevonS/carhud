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
        web.setDownloadListener(new android.webkit.DownloadListener() { @Override public void onDownloadStart(String url, String agent, String how, String type, long size) { save(url, type); } });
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
    /** a trip's file, from the Pi into the phone's Downloads (Android 10 and later let an app do that without asking) */
    private void save(final String url, final String type) {
        if (!"127.0.0.1".equals(Uri.parse(url).getHost())) return;
        if (android.os.Build.VERSION.SDK_INT < 29) { say("Saving files needs Android 10 or later. Open http://carhud.local/trips on a computer instead."); return; }
        final String name = "trip-" + Uri.parse(url).getQueryParameter("id") + (url.contains("/gpx") ? ".gpx" : ".csv"); say("Saving " + name + "...");
        new Thread("save") { @Override public void run() {
            Uri to = null; String said;
            try {
                android.content.ContentValues v = new android.content.ContentValues(); v.put("_display_name", name); v.put("mime_type", type == null || type.isEmpty() ? "application/octet-stream" : type); v.put("is_pending", 1);
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection(java.net.Proxy.NO_PROXY); c.setReadTimeout(60000);
                if (c.getResponseCode() != 200) throw new IOException("the HUD answered " + c.getResponseCode());
                to = getContentResolver().insert(Uri.parse("content://media/external/downloads"), v); if (to == null) throw new IOException("no Downloads folder");
                java.io.InputStream in = c.getInputStream(); java.io.OutputStream out = getContentResolver().openOutputStream(to);
                try { byte[] b = new byte[16384]; for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n); } finally { out.close(); in.close(); }
                v.clear(); v.put("is_pending", 0); getContentResolver().update(to, v, null, null); said = "Saved in Downloads: " + name;
            } catch (Exception e) { if (to != null) getContentResolver().delete(to, null, null); said = "Couldn't save it: " + e.getMessage(); }
            final String s = said; runOnUiThread(new Runnable() { @Override public void run() { say(s); } });
        } }.start();
    }
    private void say(String s) { android.widget.Toast.makeText(this, s, android.widget.Toast.LENGTH_LONG).show(); }
    private boolean outside(Uri u) {
        if ("rallyhud".equals(u.getScheme())) { finish(); return true; }                 // the page's own back arrow
        if ("127.0.0.1".equals(u.getHost())) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* nothing opens it */ }
        return true;
    }
    private boolean sorry;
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
                sorry = false; web.loadUrl("http://127.0.0.1:" + door.getLocalPort() + (getIntent().hasExtra("page") ? getIntent().getStringExtra("page") : "/phone/?app=1"));
            } });
        } }.start();
    }
    private void sorry() {
        if (!sorry) web.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#14202b;color:#f3f6f8;font:17px/1.5 sans-serif;margin:0;padding:18px 20px'><a href='rallyhud:back' style='color:#a9b7c2;text-decoration:none;display:inline-block;padding:12px 0'>Back</a><h2 style='font-size:26px;line-height:1.2;margin:14px 0 10px'>The HUD isn't connected</h2><p style='color:#a9b7c2;margin:0 0 12px'>This page comes from the Pi, so the car has to be on. It opens by itself once it's connected.</p><p style='color:#a9b7c2;margin:0'>" + android.text.Html.escapeHtml(Hud.get(this).bluetooth.state) + "</p>", "text/html", "utf-8", null);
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
