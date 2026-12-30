package ca.rallyhud.remote;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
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
import org.json.JSONObject;

/** The Garage: the car's upkeep. The page is android/garage.html; it works without the Pi. */
public class GarageActivity extends Activity {
    private static final String COPY = "RallyHUD-garage.json";
    private WebView web;
    private boolean started;
    private final Handler ui = new Handler();
    private final ExecutorService desk = Executors.newSingleThreadExecutor();

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this); MainActivity.dress(this, web); web.getSettings().setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Desk(), "RallyGarage"); web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return outside(r.getUrl()); }
            @SuppressWarnings("deprecation") @Override public boolean shouldOverrideUrlLoading(WebView v, String u) { return outside(Uri.parse(u)); }
        });
        web.loadUrl("file:///android_asset/garage.html");
    }
    /** links go to the browser: this page can change the records */
    private boolean outside(Uri u) { if ("https".equals(u.getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { say("No browser found."); }
        else if ("tel".equals(u.getScheme())) try { startActivity(new Intent(Intent.ACTION_DIAL, u)); } catch (ActivityNotFoundException e) { say("This device can't call."); }
        return true; }

    private final class Desk {
        @JavascriptInterface public String load() { Hud h = Hud.get(GarageActivity.this); return h.garage.load(h.trips.drives()); }
        /** empty, or what went wrong */
        @JavascriptInterface public String save(String s) {
            try { Hud.get(GarageActivity.this).garage.save(s); } catch (IOException e) { return String.valueOf(e.getMessage()); }
            GarageJob.check(GarageActivity.this, false);
            desk.execute(new Runnable() { @Override public void run() { try { copy(); } catch (Exception e) { /* the garage itself is saved; Send a copy says what's wrong */ } } });
            return "";
        }
        @JavascriptInterface public void close() { ui.post(new Runnable() { @Override public void run() { finish(); } }); }
        @JavascriptInterface public void share() { desk.execute(new Runnable() { @Override public void run() { send(); } }); }
        @JavascriptInterface public void restore() { ui.post(new Runnable() { @Override public void run() {
            try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 5); } catch (ActivityNotFoundException e) { say("This phone has no file picker."); }
        } }); }
        /** the garage is set up: reminders from now on */
        @JavascriptInterface public void remind() { ui.post(new Runnable() { @Override public void run() {
            GarageJob.plan(GarageActivity.this);
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 6);
        } }); }
    }

    /** always the same file in Downloads, where it outlives the app. Only a new one if ours is gone */
    private Uri copy() throws Exception {
        String s = Hud.get(this).garage.text(); if (s == null) throw new IOException("there's nothing to copy yet"); if (Build.VERSION.SDK_INT < 29) throw new IOException("that needs Android 10 or later");
        byte[] b = new JSONObject(s).toString(1).getBytes("UTF-8"); SharedPreferences p = getSharedPreferences("rallyhud", 0); String was = p.getString("garageCopy", "");
        if (was.length() > 0) try { write(Uri.parse(was), b); return Uri.parse(was); } catch (Exception e) { /* deleted: a new one */ }
        ContentValues v = new ContentValues(); v.put("_display_name", COPY); v.put("mime_type", "application/json");
        Uri to = getContentResolver().insert(Uri.parse("content://media/external/downloads"), v); if (to == null) throw new IOException("no Downloads folder");
        write(to, b); p.edit().putString("garageCopy", to.toString()).apply(); return to;
    }
    private void write(Uri to, byte[] b) throws IOException { OutputStream o = getContentResolver().openOutputStream(to, "wt"); if (o == null) throw new IOException("can't write"); try { o.write(b); } finally { o.close(); } }
    private void send() {
        try {
            Intent i = new Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, copy()).putExtra(Intent.EXTRA_SUBJECT, "RallyHUD garage").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(i, "Send a copy"));
        } catch (Exception e) { say("Couldn't make the copy: " + e.getMessage()); }
    }
    @Override protected void onActivityResult(int code, int result, final Intent i) {
        if (code != 5 || result != RESULT_OK || i == null || i.getData() == null) return;
        desk.execute(new Runnable() { @Override public void run() {
            try {
                final String s = "restored(" + JSONObject.quote(Garage.read(getContentResolver().openInputStream(i.getData()))).replace("\u2028", " ").replace("\u2029", " ") + ")";
                ui.post(new Runnable() { @Override public void run() { if (!isDestroyed()) web.evaluateJavascript(s, null); } });
            } catch (Exception e) { say("Couldn't read that file: " + e.getMessage()); }
        } });
    }
    private void say(final String s) { ui.post(new Runnable() { @Override public void run() { Toast.makeText(GarageActivity.this, s, Toast.LENGTH_LONG).show(); } }); }
    @Override protected void onResume() { super.onResume(); if (started) web.evaluateJavascript("window.fresh && fresh()", null); started = true; Hud.get(this).syncTrips(2); }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { desk.shutdown(); web.destroy(); super.onDestroy(); }
}
