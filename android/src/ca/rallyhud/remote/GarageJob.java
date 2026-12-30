package ca.rallyhud.remote;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.util.Date;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Twice a day, and after a trip: is something new due on the car? Then one notification, once for each thing. */
public class GarageJob extends JobService {
    private static final int ID = 7;
    static void plan(Context c) {
        JobScheduler s = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        for (JobInfo j : s.getAllPendingJobs()) if (j.getId() == ID) return;
        s.schedule(new JobInfo.Builder(ID, new ComponentName(c, GarageJob.class)).setPeriodic(12 * 3600000L).setPersisted(true).build());
    }
    @Override public boolean onStartJob(JobParameters p) { check(this, true); return false; }
    @Override public boolean onStopJob(JobParameters p) { return false; }

    /** aloud: tell about what's new; otherwise it was just seen on the screen */
    static void check(Context c, boolean aloud) {
        Hud h = Hud.get(c); JSONObject s = h.garage.summary(h.trips.drives(), new Date()); JSONArray a = s.optJSONArray("items"); if (a == null) return;
        SharedPreferences prefs = c.getSharedPreferences("rallyhud", 0); Set<String> seen = prefs.getStringSet("garageSeen", new HashSet<String>()), all = new HashSet<String>();
        StringBuilder text = new StringBuilder(); String title = null; int fresh = 0;
        for (int i = 0; i < a.length(); i++) {
            JSONObject x = a.optJSONObject(i); if ("ok".equals(x.optString("level"))) continue; all.add(x.optString("key"));
            if (!seen.contains(x.optString("key"))) { fresh++; if (title == null) title = x.optString("name") + ("over".equals(x.optString("level")) ? ": due now" : ": coming up"); text.append(text.length() > 0 ? "\n" : "").append(x.optString("name")).append(": ").append(x.optString("text")); }
        }
        if (!all.equals(seen)) prefs.edit().putStringSet("garageSeen", all).apply();
        NotificationManager m = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE); if (!aloud) { m.cancel(ID); return; } if (fresh == 0) return;
        if (fresh > 1) title = fresh + " things for " + s.optString("name");
        Notification.Builder b;
        try {
            Class<?> k = Class.forName("android.app.NotificationChannel");
            NotificationManager.class.getMethod("createNotificationChannel", k).invoke(m, k.getConstructor(String.class, CharSequence.class, int.class).newInstance("garage", "Car maintenance", 3));
            b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(c, "garage");
        } catch (Exception e) { b = new Notification.Builder(c); }
        m.notify(ID, b.setSmallIcon(R.drawable.tab_car).setContentTitle(title).setContentText(text.toString().replace("\n", ", ")).setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, ID, new Intent(c, GarageActivity.class), PendingIntent.FLAG_IMMUTABLE)).build());
    }
}
