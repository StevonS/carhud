package ca.rallyhud.remote;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Sends the phone's position to the Pi with the screen off. It stays on once started, but only runs the GPS while the
 * Pi answers. When the Pi asks, it also downloads the roads around the car over mobile data and hands them on.
 */
public class LocationService extends Service implements LocationListener {
    /** when this phone was last on the move */
    static volatile long rolled;
    static volatile String status = "";
    private static final String STOP = "stop";
    private HandlerThread thread, net;
    private Handler work, web;
    private LocationManager gps;
    private PowerManager.WakeLock awake;
    private WifiManager.WifiLock wifiLock;
    private ConnectivityManager cm;
    private ConnectivityManager.NetworkCallback mobileAsk;
    private volatile Network mobile;
    private boolean running, near;
    private long lost;                                              // since when nothing gets through; 0: all is well
    private volatile boolean downloading;

    static boolean wanted(Context c) { return c.getSharedPreferences("rallyhud", 0).getBoolean("location", false); }
    private static void want(Context c, boolean v) { c.getSharedPreferences("rallyhud", 0).edit().putBoolean("location", v).apply(); }
    /** only from the app's own screen: Android doesn't let location start from the background */
    static void start(Context c) {
        want(c, true);
        Intent i = new Intent(c, LocationService.class);
        try { Context.class.getMethod("startForegroundService", Intent.class).invoke(c, i); } catch (Exception e) { status = "Android didn't let it start. Open this app again."; }
    }
    static void stop(Context c) { want(c, false); status = ""; c.stopService(new Intent(c, LocationService.class)); }

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && STOP.equals(i.getAction())) { want(this, false); status = ""; stopSelf(); return START_NOT_STICKY; }
        try { startForeground(1, note("Waiting for the HUD")); } catch (RuntimeException e) { status = "Android stopped the location sharing. Open this app to start it again."; stopSelf(); return START_NOT_STICKY; }
        if (!running) { running = true; begin(); }
        return START_STICKY;
    }

    private void begin() {
        gps = (LocationManager) getSystemService(LOCATION_SERVICE); cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rallyhud:location"); awake.setReferenceCounted(false);
        wifiLock = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "rallyhud"); wifiLock.setReferenceCounted(false);
        thread = new HandlerThread("location"); thread.start(); work = new Handler(thread.getLooper());
        net = new HandlerThread("roads"); net.start(); web = new Handler(net.getLooper());
        say("Waiting for the HUD.");
        work.post(look);
    }
    /** is the Pi there? every few seconds until it is */
    private final Runnable look = new Runnable() { @Override public void run() {
        if (!running || near) return;
        final Hud hud = Hud.get(LocationService.this);
        if (hud.reachable()) try { hud.client.refresh(hud); arrive(); return; } catch (IOException e) { /* some other Wi-Fi */ }
        work.postDelayed(this, hud.reachable() ? 8000 : 4000);
    } };
    private void arrive() {
        near = true; lost = 0; awake.acquire(); wifiLock.acquire();
        // the car's Wi-Fi has no internet: keep mobile data up beside it for the map
        mobileAsk = new ConnectivityManager.NetworkCallback() { @Override public void onAvailable(Network n) { mobile = n; } @Override public void onLost(Network n) { mobile = null; } };
        try { cm.requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), mobileAsk); } catch (RuntimeException e) { mobileAsk = null; }
        try {
            gps.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this, thread.getLooper());
            say(gps.isProviderEnabled(LocationManager.GPS_PROVIDER) ? "Connected. Waiting for GPS." : "Turn on Location in the phone's settings.");
        } catch (RuntimeException e) { say("No permission for precise location."); }
    }
    private void leave() {
        if (!near) return;
        near = false;
        try { gps.removeUpdates(this); } catch (RuntimeException e) { /* never started */ }
        if (mobileAsk != null) { try { cm.unregisterNetworkCallback(mobileAsk); } catch (RuntimeException e) { /* gone */ } mobileAsk = null; mobile = null; }
        awake.release(); wifiLock.release();
    }

    @Override public void onLocationChanged(Location l) { if (l.hasSpeed() && l.getSpeed() > 3) rolled = android.os.SystemClock.elapsedRealtime();
        if (!near) return;
        Hud hud = Hud.get(this);
        if (l.getElapsedRealtimeNanos() < android.os.SystemClock.elapsedRealtimeNanos() - 3000000000L) { keep(hud, l); return; }       // it waited behind one that didn't get through: too late for the map, not for the trip
        String j = String.format(Locale.US, "{\"app\":true,\"time\":%d,\"fixed\":%d,\"alt\":%s,\"lat\":%.7f,\"lon\":%.7f,\"accuracy\":%.1f,\"speed\":%s,\"heading\":%s}", System.currentTimeMillis(), System.currentTimeMillis() - Math.max(0, (android.os.SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000), l.hasAltitude() ? String.format(Locale.US, "%.1f", l.getAltitude()) : "null", l.getLatitude(), l.getLongitude(), l.getAccuracy(),
            l.hasSpeed() ? String.format(Locale.US, "%.2f", l.getSpeed()) : "null", l.hasBearing() ? String.format(Locale.US, "%.1f", l.getBearing()) : "null");
        try {
            if (!hud.reachable()) throw new IOException("away");
            String r = hud.client.gps(hud, j); lost = 0;
            say("Sharing with the HUD, accurate to " + Math.round(l.getAccuracy()) + " m.");
            if (r.contains("\"url\"")) roads(new JSONObject(r));
        } catch (JSONException e) { /* no roads this time */ } catch (IOException e) {
            keep(hud, l);
            // the GPS stays on while you're driving, up to two hours, and a few minutes after: the trip gets its missing piece later
            long t = android.os.SystemClock.elapsedRealtime(); if (lost == 0) lost = t;
            if (t - lost > 5000) say("Lost the HUD. Keeping your route here until it's back.");
            if (t - lost > 180000 && (t - rolled > 180000 || t - lost > 7200000)) { leave(); work.postDelayed(look, 4000); }
        }
    }
    private static void keep(Hud h, Location l) { double no = Double.NaN; h.fixes.add(System.currentTimeMillis() - (android.os.SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000, l.getLatitude(), l.getLongitude(), l.getAccuracy(), l.hasSpeed() ? l.getSpeed() * 3.6 : no, l.hasBearing() ? l.getBearing() : no, l.hasAltitude() ? l.getAltitude() : no); }
    @Override public void onStatusChanged(String p, int s, Bundle b) { }
    @Override public void onProviderEnabled(String p) { say("Connected. Waiting for GPS."); }
    @Override public void onProviderDisabled(String p) { say("Turn on Location in the phone's settings."); }

    private void roads(JSONObject ask) throws JSONException {
        final String url = ask.getString("url"), data = ask.getString("data");
        if (downloading) return; downloading = true;
        web.post(new Runnable() { @Override public void run() {
            try {
                Network m = mobile; String j;
                try { j = fetch(m, url, data); } catch (IOException e) { if (m == null) throw e; j = fetch(null, url, data); }      // no mobile data: whatever connection there is
                Hud hud = Hud.get(LocationService.this); hud.client.roads(hud, j);
            } catch (IOException e) { /* the Pi asks again in half a minute */ } finally { downloading = false; }
        } });
    }
    private static String fetch(Network n, String url, String data) throws IOException {
        URL u = new URL(url); HttpURLConnection c = (HttpURLConnection) (n != null ? n.openConnection(u) : u.openConnection());
        try {
            c.setConnectTimeout(10000); c.setReadTimeout(30000); c.setRequestMethod("POST"); c.setDoOutput(true); c.setRequestProperty("User-Agent", "RallyHUD (github.com/StevonS/carhud)"); c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            c.getOutputStream().write(("data=" + URLEncoder.encode(data, "UTF-8")).getBytes("UTF-8"));
            if (c.getResponseCode() != 200) throw new IOException("map server " + c.getResponseCode());
            InputStream in = c.getInputStream(); ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384];
            for (int k; (k = in.read(b)) > 0; ) { o.write(b, 0, k); if (o.size() > 15000000) throw new IOException("too much map"); }
            return o.toString("UTF-8");
        } finally { c.disconnect(); }
    }

    @Override public void onDestroy() {
        if (running) {
            running = false;
            work.post(new Runnable() { @Override public void run() { leave(); thread.quitSafely(); net.quitSafely(); } });
        }
        super.onDestroy();
    }

    /* ---------- the notification Android wants while this runs ---------- */
    private void say(String s) {
        boolean same = s.replaceAll("\\d", "").equals(status.replaceAll("\\d", "")); status = s;
        if (!same && running) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(1, note(s));
    }
    /** channels came with Android 8, after the packaged SDK: reached by name */
    private Notification note(String s) {
        Notification.Builder b;
        try {
            Class<?> k = Class.forName("android.app.NotificationChannel");
            Object ch = k.getConstructor(String.class, CharSequence.class, int.class).newInstance("location", "Location sharing", 2);      // 2: quiet
            NotificationManager.class.getMethod("createNotificationChannel", k).invoke(getSystemService(NOTIFICATION_SERVICE), ch);
            b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(this, "location");
        } catch (Exception e) { b = new Notification.Builder(this); }
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, LocationService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        return b.setSmallIcon(R.drawable.tab_pages).setContentTitle("RallyHUD location").setContentText(s).setContentIntent(open).setOngoing(true)
            .addAction(new Notification.Action.Builder(null, "Stop", stop).build()).build();
    }
}
