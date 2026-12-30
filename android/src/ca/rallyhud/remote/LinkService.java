package ca.rallyhud.remote;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

/**
 * Keeps the phone awake enough to hold the Bluetooth line and to find it again. Without this, Android puts the app to
 * sleep with the screen off, and a dropped line stays dropped. It ends by itself once the HUD has been away for a while.
 */
public class LinkService extends Service {
    static volatile boolean running;
    private static volatile long until;                                // SystemClock.elapsedRealtime
    private final Handler ui = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock awake;
    private String said = "";
    private TripNote trip;
    private long copied;

    /** keep looking for at least this long */
    static void wake(Context c, int minutes) {
        until = Math.max(until, SystemClock.elapsedRealtime() + minutes * 60000L);
        if (running || !Hud.get(c).bluetooth.allowed()) return;
        // Android refuses this from the background now and then: the next occasion does it
        try { Context.class.getMethod("startForegroundService", Intent.class).invoke(c, new Intent(c, LinkService.class)); } catch (Exception e) { /* not now */ }
    }
    /** the phone connected to something over Bluetooth, the car's stereo for one: look for the HUD, even if the app wasn't running */
    public static class Nearby extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            if (!android.bluetooth.BluetoothDevice.ACTION_ACL_CONNECTED.equals(i.getAction()) || c.getSharedPreferences("rallyhud", 0).getString("hud", "").isEmpty()) return;
            wake(c.getApplicationContext(), 5);
        }
    }

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i, int flags, int id) {
        try { startForeground(2, note(said = text())); } catch (RuntimeException e) { stopSelf(); return START_NOT_STICKY; }
        if (running) return START_STICKY;
        running = true;
        if (until == 0) until = SystemClock.elapsedRealtime() + 5 * 60000L;                   // Android restarted us
        awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rallyhud:link"); awake.setReferenceCounted(false); awake.acquire();
        Hud.get(this).bluetooth.hurry(); trip = new TripNote(this); ui.post(look);
        return START_STICKY;
    }
    private String text() { Hud h = Hud.get(this); return h.overBluetooth() ? "Connected to the HUD" : h.bluetooth.state; }
    private final Runnable look = new Runnable() { @Override public void run() {
        if (!running) return;
        long now = SystemClock.elapsedRealtime();
        if (Hud.get(LinkService.this).overBluetooth()) until = Math.max(until, now + 30 * 60000L);
        else if (now > until) { stopSelf(); return; }
        String s = text(); if (!s.equals(said)) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(2, note(said = s));
        trip.look();
        // driving: the trip so far, and one older trip a minute, because it shares the line with the directions. Standing still, with
        // something left from a drive on which the line dropped: at full speed, since the power may go any moment
        Hud h = Hud.get(LinkService.this); if (!h.overBluetooth()) copied = 0;
        else { boolean still = now - LocationService.rolled > 15000, catchUp = still && h.behind(); if (now - copied > (catchUp ? 4000 : 60000)) { copied = now; h.syncTrips(catchUp ? 3 : 1); } }
        ui.postDelayed(this, 5000);
    } };
    @Override public void onDestroy() { running = false; ui.removeCallbacks(look); if (awake != null) awake.release(); super.onDestroy(); }

    private Notification note(String s) {
        Notification.Builder b;
        try {
            Class<?> k = Class.forName("android.app.NotificationChannel");
            Object ch = k.getConstructor(String.class, CharSequence.class, int.class).newInstance("link", "Connection to the HUD", 1);      // 1: tucked away at the bottom
            NotificationManager.class.getMethod("createNotificationChannel", k).invoke(getSystemService(NOTIFICATION_SERVICE), ch);
            b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(this, "link");
        } catch (Exception e) { b = new Notification.Builder(this); }
        return b.setSmallIcon(R.drawable.tab_pages).setContentTitle("RallyHUD").setContentText(s).setOngoing(true)
            .setContentIntent(PendingIntent.getActivity(this, 2, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE)).build();
    }
}
