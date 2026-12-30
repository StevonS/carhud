package ca.rallyhud.remote;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The notification with a trip's grades. The Pi usually loses its power with the key, before the trip is finished there,
 * so the phone keeps asking during the drive and uses the last answer once the HUD has been gone for two minutes.
 */
final class TripNote {
    private static final int ID = 3;
    private final Context c;
    private final SharedPreferences prefs;
    private JSONObject last;                                           // of the trip being driven
    private long gone, asked;                                          // SystemClock.elapsedRealtime; gone: 0 while connected
    private boolean busy;

    TripNote(Context c) {
        this.c = c; prefs = c.getSharedPreferences("rallyhud", 0);
        try { last = new JSONObject(prefs.getString("tripNow", "")); } catch (JSONException e) { last = null; }                // Android restarted us in between
    }
    /** every five seconds, on the main thread */
    void look() {
        final Hud hud = Hud.get(c); long now = SystemClock.elapsedRealtime();
        if (!hud.overBluetooth()) {
            if (gone == 0) gone = now;
            if (last != null && now - gone > 120000 && (LocationService.rolled == 0 || now - LocationService.rolled > 90000)) {      // still moving: only the connection is gone
                JSONObject j = last; keep(null); show(j); }
            return;
        }
        gone = 0; if (busy || now - asked < 10000) return; busy = true; asked = now;
        final String[] r = new String[1];
        hud.run(new Hud.Job() { @Override public void run(HudClient h, HudClient.Opener o) throws IOException { r[0] = h.trip(o); } }, new Hud.Done() { @Override public void done(boolean ok) { busy = false; if (ok) try { got(new JSONObject(r[0])); } catch (JSONException e) { /* an older HUD */ } } });
    }
    private void got(JSONObject j) {
        String id = j.optString("id"); if (id.isEmpty()) return;
        if (j.optBoolean("driving")) {
            keep(j);
            // it was only a gap in the connection: the trip goes on
            if (id.equals(prefs.getString("tripShown", ""))) { prefs.edit().remove("tripShown").apply(); ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(ID); }
            return;
        }
        // a finished one; from yesterday's drive or before, it's no news any more
        if (last != null && id.equals(last.optString("id"))) keep(null);
        else if (last != null) { JSONObject before = last; keep(null); show(before); return; }                                 // the Pi started again: what we had is the trip that was cut off
        if (j.isNull("age") || j.optLong("age") > 12 * 3600) return;
        show(j);
    }
    private void keep(JSONObject j) { last = j; prefs.edit().putString("tripNow", j == null ? "" : j.toString()).apply(); }

    static String title(JSONObject j) { return j.isNull("mark") ? "Trip finished" : "Trip grade: " + j.optString("grade") + " (" + j.optInt("mark") + " out of 100)"; }
    static String text(JSONObject j) {
        StringBuilder b = new StringBuilder(j.optString("km") + " km, " + j.optString("time"));
        JSONArray a = j.optJSONArray("alerts"), i = j.optJSONArray("items");
        for (int k = 0; a != null && k < a.length(); k++) b.append("\n! ").append(a.optString(k));
        for (int k = 0; i != null && k < i.length(); k++) { JSONObject x = i.optJSONObject(k); if (x != null) b.append("\n").append(x.optString("grade")).append("  ").append(x.optString("name")); }
        if (j.optString("tip").length() > 0) b.append("\n").append(j.optString("tip"));
        return b.toString();
    }
    private void show(JSONObject j) {
        String id = j.optString("id"); if (j.isNull("mark") || id.equals(prefs.getString("tripShown", ""))) return;
        try { GarageJob.check(c, true); } catch (RuntimeException e) { /* the job does it later */ }
        prefs.edit().putString("tripShown", id).putString("tripDone", j.toString()).apply();
        NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); Notification.Builder b;
        try {
            Class<?> k = Class.forName("android.app.NotificationChannel");
            NotificationManager.class.getMethod("createNotificationChannel", k).invoke(m, k.getConstructor(String.class, CharSequence.class, int.class).newInstance("trips", "Trip grades", 3));
            b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(c, "trips");
        } catch (Exception e) { b = new Notification.Builder(c); }
        String t = text(j); JSONArray a = j.optJSONArray("alerts"); String first = a != null && a.length() > 0 ? a.optString(0) : t.replace("\n", ", ");
        m.notify(ID, b.setSmallIcon(R.drawable.tab_pages).setContentTitle(title(j)).setContentText(first).setStyle(new Notification.BigTextStyle().bigText(t)).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, 3, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE)).build());
    }
}
