package ca.rallyhud.remote;

import android.media.MediaDescription;
import android.media.MediaMetadata;
import android.media.browse.MediaBrowser.MediaItem;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.service.media.MediaBrowserService;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * What Android Auto shows. Android Auto thinks this is a music app: the "songs" are the HUD's pages, and choosing
 * one switches the HUD. It makes no sound and never asks for the speakers, so your music isn't told to stop.
 */
public class CarService extends MediaBrowserService {
    private static final int GRID = 2;
    private static final String ROOT = "root", TAB_PAGES = "tab_pages", TAB_MORE = "tab_more", VOICE = "voice", TIMER = "timer_reset", HEAR = "hear";
    private MediaSession session;
    private Hud hud;

    @Override public void onCreate() {
        super.onCreate();
        hud = Hud.get(this);
        session = new MediaSession(this, "RallyHUD");
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlayFromMediaId(String id, Bundle extras) { choose(id); }
            @Override public void onPlayFromSearch(String query, Bundle extras) {
                String q = query == null ? "" : query.toLowerCase().replace("-", "").replace(" ", "");
                for (int i = 0; i < HudClient.PAGES.length; i++) if (q.contains(HudClient.NAMES[i].toLowerCase().replace("-", ""))) { choose(HudClient.PAGES[i]); return; }
                refresh();
            }
            @Override public void onSkipToNext() { turn(1); }
            @Override public void onSkipToPrevious() { turn(-1); }
            @Override public void onPlay() { refresh(); }
            @Override public void onPause() { state(PlaybackState.STATE_PAUSED, null); }
            @Override public void onStop() { state(PlaybackState.STATE_STOPPED, null); }
            @Override public void onCustomAction(String action, Bundle extras) { choose(action); }
        });
        setSessionToken(session.getSessionToken());
        state(PlaybackState.STATE_NONE, null);
        session.setActive(true);
        refresh();
    }
    @Override public void onDestroy() { session.release(); super.onDestroy(); }

    /* ---------- the lists on the car's screen ---------- */
    @Override public BrowserRoot onGetRoot(String who, int uid, Bundle hints) {
        Bundle b = new Bundle();
        b.putBoolean("android.media.browse.CONTENT_STYLE_SUPPORTED", true);
        b.putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", GRID);
        return new BrowserRoot(ROOT, b);
    }
    @Override public void onLoadChildren(String parent, Result<List<MediaItem>> result) {
        List<MediaItem> l = new ArrayList<MediaItem>();
        HudClient c = hud.client;
        if (ROOT.equals(parent)) {
            l.add(item(TAB_PAGES, "Pages", null, R.drawable.tab_pages, MediaItem.FLAG_BROWSABLE));
            l.add(item(TAB_MORE, "Controls", null, R.drawable.tab_more, MediaItem.FLAG_BROWSABLE));
        } else if (TAB_PAGES.equals(parent)) {
            for (int i = 0; i < HudClient.PAGES.length; i++)
                l.add(item(HudClient.PAGES[i], HudClient.NAMES[i], HudClient.PAGES[i].equals(c.page) ? "On the HUD" : null, icon(HudClient.PAGES[i]), MediaItem.FLAG_PLAYABLE));
        } else if (TAB_MORE.equals(parent)) {
            l.add(item(VOICE, c.voice ? "Turn voice off" : "Turn voice on", "Co-driver", R.drawable.voice, MediaItem.FLAG_PLAYABLE));
            l.add(item(HEAR, "Hear the voice", "Co-driver", R.drawable.hear, MediaItem.FLAG_PLAYABLE));
            l.add(item(TIMER, "Reset timer", "Trip", R.drawable.timer, MediaItem.FLAG_PLAYABLE));
        }
        result.sendResult(l);
    }
    private MediaItem item(String id, String title, String sub, int icon, int flag) {
        return new MediaItem(new MediaDescription.Builder().setMediaId(id).setTitle(title).setSubtitle(sub).setIconUri(uri(icon)).build(), flag);
    }
    private Uri uri(int res) { return Uri.parse("android.resource://" + getPackageName() + "/drawable/" + getResources().getResourceEntryName(res)); }
    static int icon(String p) {
        return p.equals("map") ? R.drawable.map : p.equals("engine") ? R.drawable.engine : p.equals("timer") ? R.drawable.timer : p.equals("grip") ? R.drawable.grip : p.equals("night") ? R.drawable.night : R.drawable.codriver;
    }

    /* ---------- doing it ---------- */
    private void choose(final String id) {
        hud.run(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException {
            if (VOICE.equals(id)) c.setVoice(o, !c.voice);
            else if (HEAR.equals(id)) c.hearVoice(o);
            else if (TIMER.equals(id)) c.resetTimer(o);
            else c.setPage(o, id);
        } }, after(TIMER.equals(id) ? "Timer reset" : VOICE.equals(id) ? "voice" : "On the HUD"));
    }
    private void turn(final int by) { hud.run(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.turn(o, by); } }, after("On the HUD")); }
    private void refresh() { hud.run(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.refresh(o); } }, after("On the HUD")); }

    private Hud.Done after(final String said) {
        return new Hud.Done() { @Override public void done(boolean ok) {
            HudClient c = hud.client;
            if (!ok) { state(PlaybackState.STATE_ERROR, "Can't reach the HUD. Is the Pi on, and paired with this phone?"); return; }
            String line = said.equals("voice") ? (c.voice ? "Voice on" : "Voice off") : said;
            session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_MEDIA_ID, c.page)
                .putString(MediaMetadata.METADATA_KEY_TITLE, HudClient.nameOf(c.page)).putString(MediaMetadata.METADATA_KEY_ARTIST, line)
                .putString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI, uri(icon(c.page.isEmpty() ? "codriver" : c.page)).toString()).build());
            state(PlaybackState.STATE_PLAYING, null);
            notifyChildrenChanged(TAB_PAGES); notifyChildrenChanged(TAB_MORE);
        } };
    }
    private void state(int st, String error) {
        PlaybackState.Builder b = new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_FROM_MEDIA_ID | PlaybackState.ACTION_PLAY_FROM_SEARCH | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .addCustomAction(VOICE, hud.client.voice ? "Voice off" : "Voice on", R.drawable.voice)
            .addCustomAction(TIMER, "Reset timer", R.drawable.timer)
            .setState(st, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f, SystemClock.elapsedRealtime());
        if (error != null) b.setErrorMessage(error);
        session.setPlaybackState(b.build());
    }
}
