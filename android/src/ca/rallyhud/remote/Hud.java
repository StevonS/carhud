package ca.rallyhud.remote;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Handler;
import android.os.Looper;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The one connection to the Pi, shared by the car screen and the phone screen. */
final class Hud implements HudClient.Opener {
    interface Job { void run(HudClient c, HudClient.Opener o) throws IOException; }
    interface Done { void done(boolean ok); }

    private static Hud one;
    static synchronized Hud get(Context c) { if (one == null) one = new Hud(c.getApplicationContext()); return one; }

    private static final String[] PLACES = { "10.42.0.1", "carhud.local" };
    final HudClient client = new HudClient("10.42.0.1:8078", "carhud.local:8078");
    private final ExecutorService worker = Executors.newSingleThreadExecutor(), taps = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile Network wifi;

    /** the phone's copies of the trips */
    final TripStore trips;
    /** the car's upkeep */
    final Garage garage;
    /** positions the HUD hasn't heard of yet */
    final FixLog fixes;
    final Updater updater;
    private final ExecutorService copies = Executors.newSingleThreadExecutor();
    private final java.util.concurrent.atomic.AtomicBoolean copying = new java.util.concurrent.atomic.AtomicBoolean();
    private volatile boolean near;             // the last sync over Wi-Fi got through
    private volatile Tunnel lastLine;

    private Hud(Context c) {
        trips = new TripStore(new java.io.File(c.getFilesDir(), "trips"));
        garage = new Garage(new java.io.File(c.getFilesDir(), "garage"));
        fixes = new FixLog(new java.io.File(c.getFilesDir(), "fixes.txt")); updater = new Updater(c, this);
        bluetooth = new BtLine(c, client);
        voice = new Voice(c, this);
        // the car's hotspot has no internet, so Android would send our requests out over mobile data: ask for the Wi-Fi itself
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        cm.requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { wifi = n; client.wifiAgain(); }
            @Override public void onLost(Network n) { if (n.equals(wifi)) wifi = null; }
        });
    }
    /** worth trying: Bluetooth is up, or there's some Wi-Fi */
    boolean reachable() { return wifi != null || overBluetooth(); }
    /** a plain connection to the Pi over Wi-Fi, for the pages when Bluetooth is down; null if it isn't there. Not on the main thread */
    java.net.Socket overWifi() {
        Network n = wifi; if (n == null) return null;
        for (String p : PLACES) {
            java.net.Socket s = null;
            try { s = n.getSocketFactory().createSocket(); s.connect(new java.net.InetSocketAddress(n.getByName(p), 8078), 2500); s.setTcpNoDelay(true); return s; }
            catch (IOException e) { if (s != null) try { s.close(); } catch (IOException x) { /* closed */ } }
        }
        return null;
    }
    private final TripStore.Pi pi = new TripStore.Pi() { @Override public String call(String m, String path, String body, int ms) throws IOException { return client.trips(Hud.this, m, path, body, ms); } };
    /** the Pi for the Trips page, or null when it's away */
    TripStore.Pi pi() { return overBluetooth() || near && wifi != null ? pi : null; }
    /** the car right now, for the phone's Live page and the car's screen; null when the HUD doesn't answer */
    volatile org.json.JSONObject live; volatile boolean liveOld;
    private final ExecutorService eyes = Executors.newSingleThreadExecutor();
    private volatile long liveAt; private final java.util.List<Runnable> waiting = new java.util.ArrayList<Runnable>();
    private final java.util.concurrent.atomic.AtomicBoolean looking = new java.util.concurrent.atomic.AtomicBoolean();
    /** asks once, unless it's still waiting for the last answer; `then` runs on the main thread */
    void live(Runnable then) {
        synchronized (waiting) { waiting.add(then); }              // several can ask at once: the car's screen, the phone's. Each hears of it, or its page stops
        if (!looking.compareAndSet(false, true)) return;
        eyes.execute(new Runnable() { @Override public void run() {
            try { if (!reachable()) throw new IOException("away"); live = new org.json.JSONObject(client.live(Hud.this)); liveOld = false; liveAt = android.os.SystemClock.elapsedRealtime(); }
            catch (IOException e) { if (android.os.SystemClock.elapsedRealtime() - liveAt > 12000) live = null; String m = String.valueOf(e.getMessage()); liveOld = m.endsWith("403") || m.endsWith("404"); } catch (org.json.JSONException e) { live = null; } finally { looking.set(false); }
            final java.util.List<Runnable> l; synchronized (waiting) { l = new java.util.ArrayList<Runnable>(waiting); waiting.clear(); }
            for (Runnable r : l) ui.post(r);
        } });
    }
    /** brings the phone's copies up to date, in the background; does nothing while it's still busy with that */
    void syncTrips(final int most) {
        if (!reachable() || !copying.compareAndSet(false, true)) return;
        copies.execute(new Runnable() { @Override public void run() {
            try { Tunnel t = client.tunnel; if (t != lastLine || !near) trips.again(); lastLine = t;
                // first where the phone was while the line was down: it changes the trips that are copied next
                try { for (int k = 0; k < Math.max(1, most) && fixes.send(pi); k++) { } } catch (IOException e) { if (!String.valueOf(e.getMessage()).matches(".*answered 40[34]")) throw e; }
                trips.sync(pi, most); near = true; } catch (IOException e) { near = false; } catch (RuntimeException e) { near = false; } finally { copying.set(false); }
        } });
    }
    /** something isn't on both sides yet */
    boolean behind() { return fixes.size() > 0 || trips.left() > 0; }
    boolean overBluetooth() { Tunnel t = client.tunnel; return t != null && t.alive(); }
    final BtLine bluetooth;
    @Override public HttpURLConnection open(URL u) throws IOException {
        Network n = wifi;
        return (HttpURLConnection) (n != null ? n.openConnection(u) : u.openConnection());
    }
    final Voice voice;
    void run(Job job, Done done) { run(worker, job, done); }
    /** something tapped: doesn't wait behind directions and trip news that are stuck on a bad line */
    void tap(Job job, Done done) { run(taps, job, done); }
    private void run(ExecutorService on, final Job job, final Done done) {
        on.execute(new Runnable() { @Override public void run() {
            boolean ok = false;
            try { job.run(client, Hud.this); ok = true; } catch (IOException e) { /* not reachable: done(false) says so */ } catch (RuntimeException e) { /* same */ }
            final boolean r = ok;
            ui.post(new Runnable() { @Override public void run() { done.done(r); } });
        } });
    }
}
