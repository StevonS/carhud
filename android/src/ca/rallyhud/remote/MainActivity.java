package ca.rallyhud.remote;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.IOException;

/** On the phone: is the HUD reachable, the same page buttons, and how to get it onto the car's screen. */
public class MainActivity extends Activity {
    private TextView status;
    private Button speak, maps, where, bt;
    private boolean wasUp;
    private Hud hud0() { return Hud.get(this); }
    private TextView whereNote, version;
    private String mine() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (android.content.pm.PackageManager.NameNotFoundException e) { return "?"; } }
    private final android.os.Handler ui = new android.os.Handler();
    private final Runnable tick = new Runnable() { @Override public void run() { labels(); ui.postDelayed(this, 1500); } };
    private final Button[] pages = new Button[HudClient.PAGES.length];

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        final int pad = (int) (18 * getResources().getDisplayMetrics().density);
        LinearLayout col = new LinearLayout(this); col.setOrientation(LinearLayout.VERTICAL); col.setPadding(pad, pad * 3, pad, pad * 3);
        text(col, "RallyHUD", 30, Color.WHITE);
        version = text(col, "App " + mine(), 15, 0xFFC5CDD4);
        status = text(col, "Looking for the HUD...", 17, 0xFFFFD21F);
        for (int i = 0; i < pages.length; i++) {
            final String id = HudClient.PAGES[i];
            pages[i] = button(col, HudClient.NAMES[i], new View.OnClickListener() { @Override public void onClick(View v) { go(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.setPage(o, id); } }); } });
        }
        button(col, "Open the phone page (routes and settings, needs the CarHUD Wi-Fi)", new View.OnClickListener() { @Override public void onClick(View v) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://10.42.0.1:8443/phone/"))); } catch (ActivityNotFoundException e) { status.setText("No browser on this phone."); }
        } });
        text(col, "Bluetooth", 20, Color.WHITE);
        bt = button(col, "", new View.OnClickListener() { @Override public void onClick(View v) {
            if (!hud0().bluetooth.allowed()) requestPermissions(new String[] { "android.permission.BLUETOOTH_CONNECT" }, 2);
            else startActivity(new Intent("android.settings.BLUETOOTH_SETTINGS"));
        } });
        text(col, "Pair the phone with CarHUD once and the app connects by itself, with no Wi-Fi to join. That leaves the Wi-Fi for wireless Android Auto.\n\nIn CarHUD's Bluetooth settings on the phone, turn off Media audio and Phone calls, so they stay with the car.", 16, 0xFFC5CDD4);
        text(col, "Location", 20, Color.WHITE);
        where = button(col, "", new View.OnClickListener() { @Override public void onClick(View v) { if (LocationService.wanted(MainActivity.this)) { LocationService.stop(MainActivity.this); labels(); } else share(); } });
        whereNote = text(col, "", 16, 0xFFC5CDD4);
        text(col, "Co-driver's voice", 20, Color.WHITE);
        final Hud hud = Hud.get(this);
        speak = button(col, "", new View.OnClickListener() { @Override public void onClick(View v) { hud.voice.set(!hud.voice.on()); labels(); } });
        button(col, "Hear it", new View.OnClickListener() { @Override public void onClick(View v) { go(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.hearVoice(o); } }); } });
        text(col, "The calls play like Google Maps' own directions, and your music goes down while they're spoken. Turn \"Play calls on this phone\" off on the phone page.", 16, 0xFFC5CDD4);
        text(col, "Google Maps directions", 20, Color.WHITE);
        maps = button(col, "", new View.OnClickListener() { @Override public void onClick(View v) { startActivity(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")); } });
        text(col, "Start navigating in Google Maps as usual and the next turn shows on the HUD. RallyHUD needs notification access for this. It only looks at Google Maps' notification and sends it only to the Pi.\n\nIf the switch is greyed out: phone Settings, Apps, RallyHUD, three dots, Allow restricted settings. Then try again.", 16, 0xFFC5CDD4);
        text(col, "Put it on the car's screen", 20, Color.WHITE);
        text(col, "1. Phone Settings: search for Android Auto and open it.\n2. At the bottom, tap Version, then keep tapping the version line until it offers developer settings. Accept.\n3. Tap the three dots at the top, then Developer settings, and turn on Unknown sources.\n4. In Customize launcher, make sure RallyHUD is ticked.\n5. Disconnect the phone from the car and connect it again. RallyHUD is among the car's apps.", 16, 0xFFC5CDD4);
        ScrollView s = new ScrollView(this); s.setBackgroundColor(0xFF14202B); s.addView(col); setContentView(s);
    }
    private boolean allowed() { return checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == android.content.pm.PackageManager.PERMISSION_GRANTED; }
    private void share() {
        if (!allowed()) {
            requestPermissions(new String[] { "android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.POST_NOTIFICATIONS" }, 1); return;
        }
        LocationService.start(this); labels();
    }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] answers) {
        if (code == 2) { hud0().bluetooth.hurry(); labels(); return; }
        if (allowed()) share();
        else LocationService.status = "RallyHUD needs precise location. Allow it in the phone's Settings: Apps, RallyHUD, Permissions, Location.";
        labels();
    }
    @Override protected void onPause() { ui.removeCallbacks(tick); super.onPause(); }
    private void labels() {
        boolean w = LocationService.wanted(this), up = hud0().overBluetooth();
        bt.setText(up ? "● Connected over Bluetooth" : !hud0().bluetooth.allowed() ? "Allow Bluetooth" : hud0().bluetooth.state);
        if (up != wasUp) { wasUp = up; look(); }
        where.setText(w ? "● Sharing location (tap to stop)" : "Share location");
        if (LocationService.status.length() > 0) whereNote.setText(LocationService.status);
        else whereNote.setText("Works with the screen off. Turn it on once: it waits quietly and only uses GPS while the phone can reach the HUD.");
        speak.setText(Hud.get(this).voice.on() ? "● Calls play through this app" : "Calls don't play through this app");
        String l = android.provider.Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        maps.setText(l != null && l.contains(getPackageName() + "/") ? "● Google Maps directions are allowed" : "Allow Google Maps directions");
    }
    @Override protected void onResume() { super.onResume(); if (LocationService.wanted(this) && allowed()) LocationService.start(this); hud0().bluetooth.hurry(); tick.run(); look(); }
    private void look() { go(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.refresh(o); } }); }

    private void go(Hud.Job job) {
        final Hud hud = Hud.get(this);
        hud.run(job, new Hud.Done() { @Override public void done(boolean ok) {
            String hv = hud.client.hudVersion, av = hud.client.appVersion;
            version.setText("App " + mine() + (hv.length() > 0 ? "  ·  HUD " + hv : "") + (HudClient.newer(av, mine()) ? "\nApp " + av + " is available: get it from the phone page." : HudClient.newer(mine(), av) && av.length() > 0 ? "\nThe HUD is older than this app: run carhud update on the Pi." : ""));
            status.setText(ok ? "Connected over " + (hud.overBluetooth() ? "Bluetooth" : "Wi-Fi") + ". Showing " + HudClient.nameOf(hud.client.page) + "." : "Can't reach the HUD yet.");
            for (int i = 0; i < pages.length; i++) pages[i].setText((ok && HudClient.PAGES[i].equals(hud.client.page) ? "● " : "") + HudClient.NAMES[i]);
        } });
    }
    private TextView text(LinearLayout col, String s, int size, int color) { TextView t = new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(color); t.setPadding(0, 24, 0, 24); col.addView(t); return t; }
    private Button button(LinearLayout col, String s, View.OnClickListener l) { Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextSize(18); b.setMinHeight((int) (56 * getResources().getDisplayMetrics().density)); b.setOnClickListener(l); col.addView(b); return b; }
}
