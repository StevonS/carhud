package ca.rallyhud.remote;

import android.media.MediaDescription;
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
 * one switches the HUD. It never says that it's playing, so the player card, the wheel's buttons and the speakers stay
 * with your real music app.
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
        LinkService.wake(this, 10);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlayFromMediaId(String id, Bundle extras) { choose(id); }
            @Override public void onPlayFromSearch(String query, Bundle extras) {
                String q = query == null ? "" : query.toLowerCase().replace("-", "").replace(" ", "");
                for (int i = 0; i < HudClient.PAGES.length; i++) if (q.contains(HudClient.NAMES[i].toLowerCase().replace("-", ""))) { choose(HudClient.PAGES[i]); return; }
                refresh();
            }
            @Override public void onPlay() { idle(); }                      // Android Auto may try to carry on with the app it showed last: there's nothing to play
        });
        setSessionToken(session.getSessionToken());
        idle();                                                             // and never setActive(true): that's what puts an app on the player card
        refresh();
    }
    @Override public void onDestroy() { ui.removeCallbacks(idle); session.release(); super.onDestroy(); }

    /* ---------- the lists on the car's screen ---------- */
    @Override public BrowserRoot onGetRoot(String who, int uid, Bundle hints) {
        if (hints != null && hints.getBoolean("android.service.media.extra.RECENT")) return null;      // "carry on where you left off?" isn't for us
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
        } }, after());
    }
    private void refresh() { hud.run(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.refresh(o); } }, after()); }

    private final android.os.Handler ui = new android.os.Handler();
    private final Runnable idle = new Runnable() { @Override public void run() { idle(); } };
    private Hud.Done after() {
        return new Hud.Done() { @Override public void done(boolean ok) {
            ui.removeCallbacks(idle);
            if (ok) { idle(); notifyChildrenChanged(TAB_PAGES); notifyChildrenChanged(TAB_MORE); }
            else { state(PlaybackState.STATE_ERROR, "Can't reach the HUD. Is the Pi on, and paired with this phone?"); ui.postDelayed(idle, 5000); }
        } };
    }
    private void idle() { state(PlaybackState.STATE_STOPPED, null); }
    private void state(int st, String error) {
        PlaybackState.Builder b = new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY_FROM_MEDIA_ID | PlaybackState.ACTION_PLAY_FROM_SEARCH)
            .setState(st, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f, SystemClock.elapsedRealtime());
        if (error != null) b.setErrorMessage(error);
        session.setPlaybackState(b.build());
    }
}
