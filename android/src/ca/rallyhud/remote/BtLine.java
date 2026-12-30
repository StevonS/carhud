package ca.rallyhud.remote;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.ParcelUuid;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** Keeps the Bluetooth line to the Pi up: connects when it's near, waits longer and longer when it isn't. */
final class BtLine {
    private static final UUID HUD = UUID.fromString("7a1d5c0e-52a1-4c55-9b0e-6d1f5e0ca411");       // the same as in server/phone/bt_link.py
    volatile String state = "Looking for the HUD...";
    private final Context c;
    private final HudClient client;
    private final SharedPreferences prefs;
    private final Object bell = new Object();
    private boolean rung;
    private static final int CHANNEL = 22;                             // the Pi's fixed one, for when the phone can't look it up
    private final java.util.ArrayDeque<String> log = new java.util.ArrayDeque<String>();
    /** what happened, newest last: for the app's screen */
    String history() { synchronized (log) { StringBuilder b = new StringBuilder(); for (String s : log) b.append(b.length() > 0 ? "\n" : "").append(s); return b.toString(); } }
    private String last = "";
    private void note(String s) {
        if (s.equals(last)) return; last = s;
        synchronized (log) { log.add(new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(new java.util.Date()) + "  " + s); if (log.size() > 40) log.poll(); }
    }

    BtLine(Context c, HudClient client) {
        this.c = c; this.client = client; prefs = c.getSharedPreferences("rallyhud", 0);
        // getting into the car connects the phone to its stereo: a good moment to look for the Pi
        IntentFilter f = new IntentFilter(BluetoothDevice.ACTION_ACL_CONNECTED); f.addAction(BluetoothAdapter.ACTION_STATE_CHANGED); f.addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
        c.registerReceiver(new BroadcastReceiver() { @Override public void onReceive(Context x, Intent i) {
            BluetoothDevice d = i.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
            if (BluetoothDevice.ACTION_ACL_CONNECTED.equals(i.getAction()) && d != null && d.getAddress().equals(prefs.getString("hud", ""))) return;        // that's our own attempt
            hurry();
        } }, f);
        Thread t = new Thread("bluetooth") { @Override public void run() { keep(); } }; t.setDaemon(true); t.start();
    }
    boolean allowed() { return Build.VERSION.SDK_INT < 31 || c.checkSelfPermission("android.permission.BLUETOOTH_CONNECT") == PackageManager.PERMISSION_GRANTED; }
    void hurry() { synchronized (bell) { rung = true; bell.notifyAll(); } }

    private void keep() {
        long wait = 3000; tries = 0;
        while (true) {
            boolean had = false;
            try { had = once(); } catch (RuntimeException e) { state = "Bluetooth isn't allowed or isn't there"; }
            // while LinkService runs (a drive), never more than 10 s between tries; at other times save the battery
            tries = had ? 0 : tries + 1; wait = had ? 1000 : Math.min(wait + 1500, LinkService.running ? 10000 : 60000);
            try { synchronized (bell) { if (!rung) bell.wait(wait); if (rung) { rung = false; wait = 3000; } } } catch (InterruptedException e) { /* go again */ }
            try { Thread.sleep(1000); } catch (InterruptedException e) { /* go again */ }
        }
    }
    private int tries;
    /** connects, and stays until the line drops; false if there was nothing to connect to */
    private boolean once() {
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (!allowed()) { state = "Allow Bluetooth"; return false; }
        if (a == null || !a.isEnabled()) { state = "Bluetooth is off (tap for settings)"; return false; }
        List<BluetoothDevice> l = new ArrayList<BluetoothDevice>(); String known = prefs.getString("hud", "");
        for (BluetoothDevice d : a.getBondedDevices()) {
            String n = d.getName() == null ? "" : d.getName().toLowerCase(); boolean ours = d.getAddress().equals(known) || n.contains("carhud") || n.contains("rallyhud");
            ParcelUuid[] u = d.getUuids(); if (u != null) for (ParcelUuid x : u) if (HUD.equals(x.getUuid())) ours = true;
            if (ours) { if (d.getAddress().equals(known)) l.add(0, d); else l.add(d); }
        }
        if (l.isEmpty()) { state = "Not paired with CarHUD (tap to pair)"; return false; }
        for (BluetoothDevice d : l) {
            BluetoothSocket s = null;
            try {
                s = tries % 3 == 2 ? byNumber(d) : d.createRfcommSocketToServiceRecord(HUD); connect(s);
                Tunnel t = new Tunnel(s.getInputStream(), s.getOutputStream(), s); client.tunnel = t; state = "Connected over Bluetooth"; prefs.edit().putString("hud", d.getAddress()).apply();
                note("connected"); long since = android.os.SystemClock.elapsedRealtime(); LinkService.wake(c, 30); MapsListener.lineUp();
                try { t.join(); } catch (InterruptedException e) { /* closed below */ }
                t.close(); client.tunnel = null; since = (android.os.SystemClock.elapsedRealtime() - since) / 1000; note("lost after " + (since < 120 ? since + " s" : since / 60 + " min") + ": " + (t.why.isEmpty() ? "closed" : t.why)); state = "Lost the HUD, looking for it..."; return true;
            } catch (IOException e) { state = "Paired, waiting for the HUD..."; note("can't connect: " + e.getMessage()); if (s != null) try { s.close(); } catch (IOException x) { /* closed */ } }
        }
        return false;
    }
    /** Android's connect() can hang for good when the other side vanishes half way: closing the socket ends it */
    private static void connect(final BluetoothSocket s) throws IOException {
        final java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        Thread t = new Thread("connect timeout") { @Override public void run() { try { if (!done.await(15, java.util.concurrent.TimeUnit.SECONDS)) s.close(); } catch (InterruptedException e) { /* never */ } catch (IOException e) { /* closed */ } } };
        t.setDaemon(true); t.start();
        // on its own, because closing doesn't always end it: then this one is left behind and the next try goes ahead
        final Object[] how = new Object[1]; final java.util.concurrent.CountDownLatch over = new java.util.concurrent.CountDownLatch(1);
        Thread k = new Thread("connect") { @Override public void run() { try { s.connect(); how[0] = ""; } catch (IOException e) { how[0] = e; } catch (RuntimeException e) { how[0] = new IOException(String.valueOf(e.getMessage())); } finally { done.countDown(); over.countDown(); } } };
        k.setDaemon(true); k.start();
        try { if (!over.await(20, java.util.concurrent.TimeUnit.SECONDS)) throw new IOException("Android's Bluetooth doesn't answer"); } catch (InterruptedException e) { throw new IOException("interrupted"); }
        if (how[0] instanceof IOException) throw (IOException) how[0];
    }
    /** straight to the channel, without the lookup that sometimes gets stuck; not an official call, so the ordinary one is the fallback */
    private static BluetoothSocket byNumber(BluetoothDevice d) throws IOException {
        try { return (BluetoothSocket) BluetoothDevice.class.getMethod("createRfcommSocket", int.class).invoke(d, CHANNEL); } catch (Exception e) { return d.createRfcommSocketToServiceRecord(HUD); }
    }
}
