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
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What Android Auto shows. Android Auto thinks this is a music app. Its buttons are folders, not songs (Taps.java): a
 * song would open the player, which waits for music and then says that it couldn't load your selection. It never says that it's playing, so the player card, the wheel's buttons and the speakers stay
 * with your real music app.
 */
public class CarService extends MediaBrowserService {
    private static final int GRID = 2, LIST = 1;
    private static final String ROOT = "root", TAB_PAGES = "tab_pages", TAB_MORE = "tab_more", TAB_LIVE = "tab_live", TAB_CAR = "tab_car", CAR = "car:", SWITCH = "hud:", ONE = "live:", VOICE = "voice", TIMER = "timer_reset", HEAR = "hear";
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
    @Override public void onDestroy() { ui.removeCallbacks(idle); ui.removeCallbacks(again); session.release(); super.onDestroy(); }

    /* ---------- the lists on the car's screen ---------- */
    @Override public BrowserRoot onGetRoot(String who, int uid, Bundle hints) {
        if (hints != null && hints.getBoolean("android.service.media.extra.RECENT")) return null;      // "carry on where you left off?" isn't for us
        Bundle b = new Bundle();
        b.putBoolean("android.media.browse.CONTENT_STYLE_SUPPORTED", true);
        b.putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", GRID);
        b.putInt("android.media.browse.CONTENT_STYLE_BROWSABLE_HINT", LIST);
        return new BrowserRoot(ROOT, b);
    }
    @Override public void onLoadChildren(String parent, Result<List<MediaItem>> result) {
        List<MediaItem> l = new ArrayList<MediaItem>();
        HudClient c = hud.client;
        if (ROOT.equals(parent)) {
            l.add(item(TAB_PAGES, "Pages", null, R.drawable.tab_pages, MediaItem.FLAG_BROWSABLE, GRID));
            l.add(item(TAB_LIVE, "Live", null, R.drawable.tab_live, MediaItem.FLAG_BROWSABLE));
            l.add(item(TAB_CAR, "Garage", null, R.drawable.tab_car, MediaItem.FLAG_BROWSABLE));
            l.add(item(TAB_MORE, "Controls", null, R.drawable.tab_more, MediaItem.FLAG_BROWSABLE, GRID));
        } else if (Taps.is(parent)) {
            touched(l, parent);
        } else if (c.plain && (TAB_PAGES.equals(parent) || TAB_MORE.equals(parent))) {
            l.add(item(TAB_LIVE, "This HUD changes its screens by itself", "Live readings are in the Live tab", R.drawable.tab_pages, MediaItem.FLAG_BROWSABLE)); other(l, c);
        } else if (TAB_PAGES.equals(parent)) {
            pages(l, c.page);
        } else if (TAB_LIVE.equals(parent)) {
            live(l); seen = SystemClock.elapsedRealtime(); ui.removeCallbacks(again); ui.postDelayed(again, hud.live == null ? 1000 : 2000);
        } else if (TAB_CAR.equals(parent) || parent.startsWith(CAR)) {
            car(l, TAB_CAR.equals(parent) ? null : parent.substring(CAR.length()));
        } else if (parent.startsWith(ONE)) {
            about(l, parent.substring(ONE.length()));
        } else if (TAB_MORE.equals(parent)) {
            controls(l, c, null);
        }
        result.sendResult(l);
    }
    /* ---------- the buttons ---------- */
    private final Taps taps = new Taps(System.currentTimeMillis());
    private String failed;                                          // the button that didn't get through
    private MediaItem button(String list, String what, String title, String sub, int icon) { return taps.peeks ? item(what, title, sub, icon, MediaItem.FLAG_PLAYABLE) : item(list + what, title, sub, icon, MediaItem.FLAG_BROWSABLE, GRID); }
    private void pages(List<MediaItem> l, String on) {
        String t = taps.list(); for (int i = 0; i < HudClient.PAGES.length; i++) l.add(button(t, HudClient.PAGES[i], HudClient.NAMES[i], HudClient.PAGES[i].equals(on) ? "On the HUD" : null, icon(HudClient.PAGES[i])));
    }
    private void controls(List<MediaItem> l, HudClient c, String did) {
        String t = taps.list();
        l.add(button(t, VOICE, c.voice ? "Turn voice off" : "Turn voice on", VOICE.equals(did) ? c.voice ? "It's on" : "It's off" : "Co-driver", R.drawable.voice));
        l.add(button(t, HEAR, "Hear the voice", HEAR.equals(did) ? "Listen" : "Co-driver", R.drawable.hear));
        l.add(button(t, TIMER, "Reset timer", TIMER.equals(did) ? "Done" : "Trip", R.drawable.timer)); other(l, c);
    }
    /** a button's own list: do it the first time, and show the same buttons with what it changed */
    private void touched(List<MediaItem> l, final String id) {
        final String what = Taps.what(id); HudClient c = hud.client; final boolean now = taps.touch(id, SystemClock.elapsedRealtime());
        if (now) { failed = null; ui.postDelayed(new Runnable() { @Override public void run() { if (taps.stands(id)) choose(what); else { notifyChildrenChanged(TAB_PAGES); notifyChildrenChanged(TAB_MORE); } } }, 160); }
        if (what.equals(failed)) l.add(button(taps.list(), what, "The HUD didn't answer", "Try again", R.drawable.live_warn));
        boolean page = java.util.Arrays.asList(HudClient.PAGES).contains(what);
        if (what.startsWith(SWITCH)) {
            boolean eva = what.equals(SWITCH + "eva");
            if (c.plain == eva && !now) { if (eva) l.add(item(TAB_LIVE, "Evangelion HUD is on", "It changes its screens by itself", R.drawable.tab_pages, MediaItem.FLAG_BROWSABLE)); else pages(l, c.page); other(l, c); }
            else if (!what.equals(failed)) l.add(item(TAB_LIVE, eva ? "Starting the Evangelion HUD" : "Changing to the Rally HUD", "It can take a moment", R.drawable.tab_pages, MediaItem.FLAG_BROWSABLE));
        } else if (page) pages(l, now ? what : c.page);
        else controls(l, c, now && VOICE.equals(what) || what.equals(failed) ? null : what);
    }
    /* The car right now, as rows: the first is the most important tip, then the readings, always in the same order so
     * nothing jumps about. Android Auto asks for the list again after notifyChildrenChanged, but only while it's on the
     * screen; so the asking stops by itself when you go to another tab. Rows open an explanation instead of "playing". */
    private long seen;
    private final Runnable again = new Runnable() { @Override public void run() {
        // Android Auto now and then skips a reload, and that must not be the end of it: ask again until it has been gone for 10 minutes
        long away = SystemClock.elapsedRealtime() - seen; ui.removeCallbacks(this); if (away < 600000) ui.postDelayed(this, away < 60000 ? 5000 : 20000);
        hud.live(new Runnable() { @Override public void run() { notifyChildrenChanged(TAB_LIVE); } }); } };
    private void live(List<MediaItem> l) {
        JSONObject j = hud.live; JSONArray tips = j == null ? null : j.optJSONArray("tips"), items = j == null ? null : j.optJSONArray("items");
        if (tips == null || tips.length() == 0) { l.add(row("tip", hud.liveOld ? "The HUD needs an update" : "Looking for the HUD", hud.liveOld ? "Run carhud update on the Pi" : "Live readings come back by themselves", "off")); return; }
        JSONObject t = tips.optJSONObject(0); l.add(row("tip", t.optString("title"), t.optString("text"), t.optString("level")));
        for (int i = 0; items != null && i < items.length(); i++) { JSONObject r = items.optJSONObject(i); l.add(row(r.optString("id"), r.optString("name") + "  " + r.optString("value") + " " + r.optString("unit"), r.optString("word"), r.optString("level"))); }
    }
    private MediaItem row(String id, String title, String sub, String level) { return item(ONE + id, title, sub, level.equals("act") || level.equals("watch") ? R.drawable.live_warn : level.equals("cold") ? R.drawable.live_cold : level.equals("ok") ? R.drawable.live_ok : R.drawable.tab_live, MediaItem.FLAG_BROWSABLE); }
    /** what's due on the car, from the phone; one row opens what to know about it. Logging it is for the phone, parked */
    private void car(List<MediaItem> l, String one) {
        JSONObject s = hud.garage.summary(hud.trips.drives(), new java.util.Date()); JSONArray a = s.optJSONArray("items");
        if (a == null) { l.add(garage("none", "Set up the garage", "In the RallyHUD app on the phone, when you're parked", "off")); return; }
        int due = s.optInt("over") + s.optInt("soon");
        if (one == null || one.equals("none")) l.add(garage("none", due == 0 ? "Nothing is due" : due == 1 ? "One thing needs doing" : due + " things need doing", s.optInt("km") >= 0 ? Garage.num(s.optInt("km")) + " km" : "", due == 0 ? "ok" : "soon"));
        for (int i = 0, n = 0; i < a.length() && n < 8; i++) { JSONObject x = a.optJSONObject(i); if (one == null || one.equals(x.optString("id"))) { n++; l.add(garage(x.optString("id"), x.optString("name"), one == null ? x.optString("text") : x.optString("text") + ". " + x.optString("how"), x.optString("level"))); } }
        if (l.isEmpty()) car(l, null);
    }
    private MediaItem garage(String id, String title, String sub, String level) { return item(CAR + id, title, sub, level.equals("over") || level.equals("soon") ? R.drawable.live_warn : level.equals("ok") ? R.drawable.live_ok : R.drawable.tab_car, MediaItem.FLAG_BROWSABLE); }
    private void about(List<MediaItem> l, String id) {
        JSONObject j = hud.live; if (j == null) { live(l); return; }
        JSONArray a = j.optJSONArray(id.equals("tip") ? "tips" : "items");
        for (int i = 0; a != null && i < a.length(); i++) {
            JSONObject r = a.optJSONObject(i);
            if (id.equals("tip")) l.add(row("tip", r.optString("title"), r.optString("text"), r.optString("level")));
            else if (id.equals(r.optString("id"))) { l.add(row(id, r.optString("word"), r.optString("text"), r.optString("level"))); if (!r.isNull("top")) l.add(row(id, "Highest " + r.optString("top") + " " + r.optString("unit"), "Since the engine started", "off")); }
        }
        if (l.isEmpty()) live(l);
    }
    /** the HUD that isn't on, if this Pi has it */
    private void other(List<MediaItem> l, HudClient c) {
        if (c.plain && !c.huds.isEmpty()) l.add(button(taps.list(), SWITCH + "rally", "Rally HUD", "Change to it", R.drawable.codriver));
        else if (c.huds.contains("\"id\":\"eva\",\"name\":\"Evangelion\",\"ready\":true")) l.add(button(taps.list(), SWITCH + "eva", "Evangelion HUD", "Change to it", R.drawable.tab_pages));
    }
    /** style: how the list inside it looks, GRID for big buttons */
    private MediaItem item(String id, String title, String sub, int icon, int flag, int style) {
        Bundle b = new Bundle(); b.putInt("android.media.browse.CONTENT_STYLE_BROWSABLE_HINT", style); b.putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", GRID);
        return new MediaItem(new MediaDescription.Builder().setMediaId(id).setTitle(title).setSubtitle(sub).setIconUri(uri(icon)).setExtras(b).build(), flag);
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
        final Hud.Done then = after();
        hud.tap(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException {
            if (id.startsWith(SWITCH)) c.setHud(o, id.substring(SWITCH.length()));
            else if (VOICE.equals(id)) c.setVoice(o, !c.voice);
            else if (HEAR.equals(id)) c.hearVoice(o);
            else if (TIMER.equals(id)) c.resetTimer(o);
            else c.setPage(o, id);
        } }, new Hud.Done() { @Override public void done(boolean ok) { failed = ok ? null : id; for (String open : taps.open()) notifyChildrenChanged(open); then.done(ok); } });
    }
    private void refresh() { hud.run(new Hud.Job() { @Override public void run(HudClient c, HudClient.Opener o) throws IOException { c.refresh(o); } }, after()); }

    private final android.os.Handler ui = new android.os.Handler();
    private final Runnable idle = new Runnable() { @Override public void run() { idle(); } };
    private Hud.Done after() {
        return new Hud.Done() { @Override public void done(boolean ok) {
            ui.removeCallbacks(idle);
            if (ok) { idle(); notifyChildrenChanged(TAB_PAGES); notifyChildrenChanged(TAB_MORE); }
            else if (!taps.peeks) { idle(); notifyChildrenChanged(TAB_PAGES); notifyChildrenChanged(TAB_MORE); }      // the list itself says it (touched)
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
