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

    BtLine(Context c, HudClient client) {
        this.c = c; this.client = client; prefs = c.getSharedPreferences("rallyhud", 0);
        // getting into the car connects the phone to its stereo: a good moment to look for the Pi
        IntentFilter f = new IntentFilter(BluetoothDevice.ACTION_ACL_CONNECTED); f.addAction(BluetoothAdapter.ACTION_STATE_CHANGED); f.addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
        c.registerReceiver(new BroadcastReceiver() { @Override public void onReceive(Context x, Intent i) { hurry(); } }, f);
        Thread t = new Thread("bluetooth") { @Override public void run() { keep(); } }; t.setDaemon(true); t.start();
    }
    boolean allowed() { return Build.VERSION.SDK_INT < 31 || c.checkSelfPermission("android.permission.BLUETOOTH_CONNECT") == PackageManager.PERMISSION_GRANTED; }
    void hurry() { synchronized (bell) { rung = true; bell.notifyAll(); } }

    private void keep() {
        long wait = 5000;
        while (true) {
            boolean had = false;
            try { had = once(); } catch (RuntimeException e) { state = "Bluetooth isn't allowed or isn't there"; }
            wait = had ? 3000 : Math.min(wait * 2, 60000);
            try { synchronized (bell) { if (!rung) bell.wait(wait); if (rung) { rung = false; wait = 5000; } } } catch (InterruptedException e) { /* go again */ }
            try { Thread.sleep(1000); } catch (InterruptedException e) { /* go again */ }
        }
    }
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
                s = d.createRfcommSocketToServiceRecord(HUD); s.connect();
                Tunnel t = new Tunnel(s.getInputStream(), s.getOutputStream(), s); client.tunnel = t; state = "Connected over Bluetooth"; prefs.edit().putString("hud", d.getAddress()).apply();
                try { t.join(); } catch (InterruptedException e) { /* closed below */ }
                t.close(); client.tunnel = null; state = "Lost the HUD, looking for it..."; return true;
            } catch (IOException e) { state = "Paired, waiting for the HUD..."; if (s != null) try { s.close(); } catch (IOException x) { /* closed */ } }
        }
        return false;
    }
}
