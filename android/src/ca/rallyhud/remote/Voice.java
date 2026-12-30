package ca.rallyhud.remote;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import java.io.IOException;
import java.util.concurrent.LinkedBlockingDeque;
import java.util.concurrent.TimeUnit;

/**
 * Plays the co-driver's calls the way a navigation app plays its directions, so Android turns the music down
 * for them. The Pi makes the sound; while this is connected, the Pi and the phone page stay quiet.
 */
final class Voice {
    private static final class Call { boolean urgent; int rate; byte[] pcm; long at; }
    private final AudioManager am;
    private final SharedPreferences prefs;
    private final Hud hud;
    private final LinkedBlockingDeque<Call> queue = new LinkedBlockingDeque<Call>();
    private volatile boolean on;
    private volatile AudioTrack playing;
    private Thread ears;
    private final AudioAttributes kind = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();

    Voice(Context c, Hud hud) {
        this.hud = hud; am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE); prefs = c.getSharedPreferences("rallyhud", 0); on = prefs.getBoolean("voice", true);
        Thread mouth = new Thread("mouth") { @Override public void run() { speak(); } }; mouth.setDaemon(true); mouth.start();
        if (on) begin();
    }
    boolean on() { return on; }
    synchronized void set(boolean v) { on = v; prefs.edit().putBoolean("voice", v).apply(); if (v) begin(); else if (ears != null) ears.interrupt(); }

    private synchronized void begin() {
        if (ears != null && ears.isAlive()) return;
        ears = new Thread("ears") { @Override public void run() {
            while (on) {
                if (!hud.reachable() || hud.client.plain) { try { Thread.sleep(3000); } catch (InterruptedException e) { /* look at `on` again */ } continue; }
                try {
                    hud.client.listen(hud, new HudClient.Ear() {
                        @Override public void open() { }
                        @Override public void hear(boolean urgent, int rate, byte[] pcm) {
                            if (!on) throw new IllegalStateException("off");
                            Call c = new Call(); c.urgent = urgent; c.rate = rate; c.pcm = pcm; c.at = System.currentTimeMillis();
                            queue.clear();                                     // only the newest call is worth hearing
                            AudioTrack t = playing; if (urgent && t != null) try { t.pause(); t.flush(); } catch (IllegalStateException e) { /* just ended */ }
                            queue.add(c);
                        }
                    });
                } catch (IOException e) { /* not at the car: try again below */ } catch (RuntimeException e) { /* same */ }
                try { Thread.sleep(5000); } catch (InterruptedException e) { /* look at `on` again */ }
            }
        } };
        ears.setDaemon(true); ears.start();
    }

    private void speak() {
        Object focus = focusRequest();
        boolean held = false;
        while (true) {
            Call c;
            try { c = queue.poll(held ? 400 : 3600000, TimeUnit.MILLISECONDS); } catch (InterruptedException e) { continue; }
            if (c == null) { if (held) { focus("abandonAudioFocusRequest", focus); held = false; } continue; }
            if (System.currentTimeMillis() - c.at > 1500) continue;             // too late to be useful
            try {
                held = focus("requestAudioFocus", focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
                if (!held) continue;                                            // a phone call, for one
                play(c);
            } catch (RuntimeException e) { /* no sound this time */ }
        }
    }
    // Android 8's AudioFocusRequest, by name: the packaged SDK that android/build.sh compiles against is older than that
    private Object focusRequest() {
        try {
            Class<?> b = Class.forName("android.media.AudioFocusRequest$Builder");
            Object o = b.getConstructor(int.class).newInstance(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            b.getMethod("setAudioAttributes", AudioAttributes.class).invoke(o, kind);
            return b.getMethod("build").invoke(o);
        } catch (Exception e) { return null; }
    }
    private int focus(String method, Object request) {
        try { return (Integer) AudioManager.class.getMethod(method, Class.forName("android.media.AudioFocusRequest")).invoke(am, request); }
        catch (Exception e) { return AudioManager.AUDIOFOCUS_REQUEST_GRANTED; }      // speak anyway, over the music
    }
    private void play(Call c) {
        AudioTrack t = new AudioTrack.Builder().setAudioAttributes(kind).setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(c.pcm.length)
            .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(c.rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).build();
        try {
            t.write(c.pcm, 0, c.pcm.length); playing = t; t.play();
            int frames = c.pcm.length / 2; long end = System.currentTimeMillis() + frames * 1000L / c.rate + 600;
            while (System.currentTimeMillis() < end && t.getPlayState() == AudioTrack.PLAYSTATE_PLAYING && t.getPlaybackHeadPosition() < frames) Thread.sleep(30);
        } catch (InterruptedException e) { /* stop early */ } finally { playing = null; t.release(); }
    }
}
