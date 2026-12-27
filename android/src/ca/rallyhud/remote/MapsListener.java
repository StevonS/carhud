package ca.rallyhud.remote;

import android.app.Notification;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.Icon;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.RemoteViews;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Google Maps shows its next turn in a notification while it navigates. This passes that one notification's text and
 * arrow to the Pi, which does the reading (server/gmaps.js). Nothing from any other app is looked at.
 */
public class MapsListener extends NotificationListenerService {
    private static final String MAPS = "com.google.android.apps.maps";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private String key, last;
    private final Runnable again = new Runnable() { @Override public void run() { if (last != null) { send(last); ui.postDelayed(this, 15000); } } };

    @Override public void onListenerConnected() {
        Hud.get(this);
        try { for (StatusBarNotification s : getActiveNotifications()) onNotificationPosted(s); } catch (RuntimeException e) { /* none */ }
    }
    public void onListenerDisconnected() { stop(); }
    @Override public void onNotificationPosted(final StatusBarNotification s) {
        if (!MAPS.equals(s.getPackageName())) return;
        final Notification n = s.getNotification();
        // the guidance one stays put while you drive; "how was this place?" and the like don't
        if (!s.isOngoing() || !("navigation".equals(n.category) || n.category == null)) return;
        ui.post(new Runnable() { @Override public void run() {
            String j; try { j = json(n); } catch (RuntimeException e) { return; }
            key = s.getKey(); if (j.equals(last)) return;
            last = j; ui.removeCallbacks(again); again.run();
        } });
    }
    @Override public void onNotificationRemoved(StatusBarNotification s) { if (MAPS.equals(s.getPackageName())) { final String k = s.getKey(); ui.post(new Runnable() { @Override public void run() { if (k.equals(key)) stop(); } }); } }

    private void stop() { ui.removeCallbacks(again); if (last != null) { last = null; key = null; send(null); } }
    private void send(final String j) {
        Hud.get(this).run(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.maps(o, j); } }, new Hud.Done() { @Override public void done(boolean ok) { } });
    }

    private String json(Notification n) {
        Bundle x = n.extras;
        StringBuilder b = new StringBuilder("{");
        String[][] f = { { "title", "android.title" }, { "text", "android.text" }, { "big", "android.bigText" }, { "sub", "android.subText" }, { "info", "android.infoText" }, { "short", "android.shortCriticalText" } };
        for (String[] k : f) b.append(HudClient.quote(k[0])).append(':').append(HudClient.quote(x.getCharSequence(k[1]))).append(',');
        List<String> v = new ArrayList<String>();
        texts(n.bigContentView, v); texts(n.contentView, v);
        b.append("\"views\":["); for (int i = 0; i < v.size() && i < 12; i++) b.append(i > 0 ? "," : "").append(HudClient.quote(v.get(i))); b.append(']');
        String p = arrow(n); if (p != null) b.append(",\"icon\":").append(HudClient.quote(p));
        return b.append('}').toString();
    }
    /** some versions of Maps draw their own layout: take the words out of it */
    private void texts(RemoteViews r, List<String> out) {
        if (r == null) return;
        try { walk(r.apply(getApplicationContext(), new FrameLayout(this)), out); } catch (Exception e) { /* a layout this phone can't build */ }
    }
    private void walk(View v, List<String> out) {
        if (v.getVisibility() != View.VISIBLE) return;
        if (v instanceof TextView) { String s = ((TextView) v).getText().toString().trim(); if (s.length() > 0 && s.length() < 120 && !out.contains(s)) out.add(s); }
        else if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) walk(((ViewGroup) v).getChildAt(i), out);
    }
    /** the arrow as a small yellow picture, whatever colours Maps used */
    private String arrow(Notification n) {
        Icon i = n.getLargeIcon(); if (i == null) return null;
        Drawable d = i.loadDrawable(this); if (d == null) return null;
        final int S = 96; Bitmap b = Bitmap.createBitmap(S, S, Bitmap.Config.ARGB_8888); d.setBounds(0, 0, S, S); d.draw(new Canvas(b));
        int[] p = new int[S * S]; b.getPixels(p, 0, S, 0, 0, S, S);
        int solid = 0; for (int c : p) if (c >>> 24 > 200) solid++;
        int bg = p[S / 2 + S * 6]; boolean filled = solid > S * S * 0.6;                // a coloured tile or disc behind the arrow
        for (int k = 0; k < p.length; k++) {
            int c = p[k], a = c >>> 24;
            if (filled) a = Math.min(255, 2 * (Math.abs((c >> 16 & 255) - (bg >> 16 & 255)) + Math.abs((c >> 8 & 255) - (bg >> 8 & 255)) + Math.abs((c & 255) - (bg & 255))) / 3) * a / 255;
            p[k] = a << 24 | 0xFFD21F;
        }
        b.setPixels(p, 0, S, 0, 0, S, S);
        ByteArrayOutputStream o = new ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.PNG, 100, o);
        return "data:image/png;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
    }
}
