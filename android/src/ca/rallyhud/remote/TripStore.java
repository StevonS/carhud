package ca.rallyhud.remote;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The phone's own copy of every trip. The Trips page reads from here, so it opens without the Pi. A trip is copied while
 * it's being driven too: the Pi loses its power with the key, long before it can hand over a finished one.
 * Plain Java and org.json, so test/TripStoreTest.java can run it against a real server.
 *
 * index.json: { trips: { id: { item: as in the Pi's list, key: what it was copied from, need: not copied yet, part: still driving then } },
 *               todo: [renames and deletes the Pi hasn't heard of], rev, care }.  <id>.json.gz, <id>.csv.gz, <id>.gpx.gz
 */
final class TripStore {
    /** the Pi, however it's reached */
    interface Pi { String call(String method, String path, String body, int ms) throws IOException; }
    private static final int SHORTEST = 300;                      // metres, as on the Pi
    private final File dir;
    private JSONObject trips = new JSONObject(), care;
    private JSONArray todo = new JSONArray();
    private String rev = "";
    private JSONObject now; private long nowAt, liveAt; private boolean full, told;

    TripStore(File dir) {
        this.dir = dir; dir.mkdirs();
        try {
            JSONObject j = new JSONObject(new String(bytes(new FileInputStream(new File(dir, "index.json"))), "UTF-8"));
            trips = j.getJSONObject("trips"); todo = j.getJSONArray("todo"); rev = j.optString("rev"); care = j.optJSONObject("care");
        } catch (IOException e) { /* none yet */ } catch (JSONException e) { /* unreadable: the Pi has them all */ }
    }

    /* ---------- the page's questions ---------- */
    /** answers from the phone; `pi` (null when it's away) is only asked for what the phone can't know */
    String ask(Pi pi, String path, String body) {
        try {
            if (path.equals("/api/trips")) return list(pi != null).toString();
            if (path.startsWith("/api/trips/get?id=")) return detail(pi, path.substring(18));
            if (path.equals("/api/trips/care")) { synchronized (this) { if (care != null) return care.toString(); } if (pi == null) return error("The advice comes with your first trips. Connect to the HUD once."); return pi.call("GET", path, null, 15000); }
            if (path.equals("/api/trips/clock")) return "{}";                                         // sync() tells it
            if (path.equals("/api/trips/rename") || path.equals("/api/trips/delete")) return change(pi, path, new JSONObject(body));
            if (path.equals("/api/trips/end") || path.equals("/api/trips/baseline")) { if (pi == null) return error("That needs the HUD, and it isn't connected."); synchronized (this) { rev = ""; } return pi.call("POST", path, body, 30000); }
            return error("Unknown: " + path);
        } catch (IOException e) { return error("The HUD didn't answer (" + e.getMessage() + ")."); }
        catch (JSONException e) { return error("Couldn't read that (" + e.getMessage() + ")."); }
    }
    private static String error(String s) { try { return new JSONObject().put("error", s).toString(); } catch (JSONException e) { return "{}"; } }

    private synchronized JSONObject list(boolean near) throws JSONException {
        boolean live = near && now != null && System.currentTimeMillis() - nowAt < 40000;
        List<JSONObject> a = new ArrayList<JSONObject>();
        for (Iterator<?> i = trips.keys(); i.hasNext(); ) {
            String id = (String) i.next(); if (live && id.equals(now.optString("id"))) continue;
            JSONObject e = trips.getJSONObject(id); a.add(new JSONObject(e.getJSONObject("item").toString()).put("part", e.optBoolean("part")));
        }
        Collections.sort(a, new Comparator<JSONObject>() { @Override public int compare(JSONObject x, JSONObject y) { return Long.compare(y.optLong("start"), x.optLong("start")); } });
        return new JSONObject().put("trips", new JSONArray(a)).put("now", live ? now : JSONObject.NULL).put("full", near && full).put("near", near);
    }
    private String detail(Pi pi, String id) throws IOException, JSONException {
        JSONObject e; boolean live; synchronized (this) { e = trips.optJSONObject(id); live = now != null && id.equals(now.optString("id")); }
        IOException bad = null;
        if (pi != null && (live || e == null || e.optBoolean("need") || !has(id, "json"))) try { return pi.call("GET", "/api/trips/get?id=" + id, null, 30000); } catch (IOException x) { bad = x; }
        if (!has(id, "json")) return error(bad != null ? "The HUD didn't answer (" + bad.getMessage() + ")." : "This trip isn't on the phone yet. It's copied while the HUD is connected.");
        JSONObject r = new JSONObject(new String(read(id, "json"), "UTF-8"));
        if (e != null) { r.getJSONObject("summary").put("name", e.getJSONObject("item").optString("name")); r.put("part", e.optBoolean("part")); }
        return r.put("live", false).toString();
    }
    private String change(Pi pi, String path, JSONObject b) throws JSONException, IOException {
        String id = b.getString("id"); boolean known;
        synchronized (this) {
            JSONObject e = trips.optJSONObject(id); known = e != null; boolean live = now != null && id.equals(now.optString("id"));
            if (path.endsWith("delete")) { if (live && pi != null) return error("This trip is still being recorded."); trips.remove(id); for (String x : new String[] { "json", "csv", "gpx" }) file(id, x).delete(); }
            else if (known) e.getJSONObject("item").put("name", b.optString("name").trim());
            if (known) { todo.put(new JSONObject().put("path", path).put("body", b)); keep(); }
        }
        if (!known) { if (pi == null) return error("That needs the HUD, and it isn't connected."); pi.call("POST", path, b.toString(), 8000); }
        else if (pi != null) try { tellPi(pi); } catch (IOException e) { /* at the next connection */ }
        return "{}";
    }

    /** [[start in ms, metres], ...] of the trips whose date is known, for the Garage's odometer */
    synchronized JSONArray drives() {
        JSONArray a = new JSONArray();
        for (Iterator<?> i = trips.keys(); i.hasNext(); ) { JSONObject t = trips.optJSONObject((String) i.next()).optJSONObject("item"); if (t != null && t.optBoolean("clock")) a.put(new JSONArray().put(t.optLong("start")).put(t.optInt("dist"))); }
        return a;
    }

    /* ---------- copying ---------- */
    /** what's new on the Pi, and at most `most` trips copied; true if the list changed */
    boolean sync(Pi pi, int most) throws IOException {
        try {
            if (!told) { pi.call("POST", "/api/trips/clock", "{\"time\":" + System.currentTimeMillis() + "}", 8000); told = true; }              // the Pi has no clock of its own
            tellPi(pi); boolean news = false;
            JSONObject s = new JSONObject(pi.call("GET", "/api/trips?now=1", null, 20000));
            String r = s.optString("rev"); boolean other; synchronized (this) { other = r.isEmpty() || !r.equals(rev); }
            if (other) {
                JSONObject all = s.has("trips") ? s : new JSONObject(pi.call("GET", "/api/trips", null, 30000)); JSONObject c = new JSONObject(pi.call("GET", "/api/trips/care", null, 20000));
                synchronized (this) { news = merge(all.getJSONArray("trips"), s.optJSONObject("now")); rev = r; if (!c.has("error")) care = c; keep(); }
            }
            JSONObject n = s.optJSONObject("now"); synchronized (this) { now = n; nowAt = System.currentTimeMillis(); full = s.optBoolean("full"); }
            if (n != null && n.optInt("dist") >= SHORTEST && System.currentTimeMillis() - liveAt > (n.optInt("duration") < 600 ? 60000 : 120000)) { live(pi, n.getString("id")); liveAt = System.currentTimeMillis(); }
            for (int k = 0; k < most; k++) { String id = next(); if (id == null) break; copy(pi, id); news = true; }
            return news;
        } catch (JSONException e) { throw new IOException("unreadable: " + e.getMessage()); }
    }
    /** a new connection: it may be a Pi that just started */
    void again() { told = false; }
    /** trips still to be copied */
    synchronized int left() { int n = 0; for (Iterator<?> i = trips.keys(); i.hasNext(); ) if (trips.optJSONObject((String) i.next()).optBoolean("need")) n++; return n; }

    private void tellPi(Pi pi) throws IOException, JSONException {
        while (true) {
            JSONObject t; synchronized (this) { if (todo.length() == 0) return; t = todo.getJSONObject(0); }
            // a "no" (it has no such trip) is an answer too; a HUD that's too old says 403, and gets it after its update
            try { pi.call("POST", t.getString("path"), t.getJSONObject("body").toString(), 8000); } catch (IOException e) { if (!String.valueOf(e.getMessage()).endsWith("answered 400")) throw e; }
            synchronized (this) { JSONArray rest = new JSONArray(); for (int i = 0; i < todo.length(); i++) if (todo.get(i) != t) rest.put(todo.get(i)); todo = rest; keep(); }
        }
    }
    private static String keyOf(JSONObject i) { JSONObject g = i.optJSONObject("grades"); return i.optLong("start") + "|" + i.optBoolean("clock") + "|" + i.optDouble("duration") + "|" + i.optInt("dist") + "|" + i.optString("fuel") + "|" + (g == null ? "" : g.optString("mark") + "|" + g.optString("alerts")) + (i.optInt("fixes") > 0 ? "|" + i.optInt("fixes") : ""); }
    /** the Pi's list on top of ours. What the Pi no longer has stays on the phone */
    private boolean merge(JSONArray a, JSONObject driving) throws JSONException {
        boolean news = false; Set<String> gone = new HashSet<String>(), there = new HashSet<String>();
        for (int i = 0; i < todo.length(); i++) if (todo.getJSONObject(i).getString("path").endsWith("delete")) gone.add(todo.getJSONObject(i).getJSONObject("body").getString("id"));
        for (int i = 0; i < a.length(); i++) {
            JSONObject t = a.getJSONObject(i); String id = t.getString("id"), key = keyOf(t); there.add(id); if (gone.contains(id) || !id.matches("[a-z0-9-]{1,60}")) continue;
            JSONObject e = trips.optJSONObject(id);
            if (e == null || !key.equals(e.optString("key"))) { trips.put(id, new JSONObject().put("item", t).put("key", key).put("need", true)); news = true; }
            else { e.put("item", t); if (!whole(id)) e.put("need", true); }                 // copied, but the file isn't there or isn't complete
        }
        // begun, but in the end too short for the Pi to keep
        List<String> drop = new ArrayList<String>();
        for (Iterator<?> i = trips.keys(); i.hasNext(); ) { String id = (String) i.next(); JSONObject e = trips.getJSONObject(id); if (e.optBoolean("part") && !there.contains(id) && (driving == null || !id.equals(driving.optString("id"))) && e.getJSONObject("item").optInt("dist") < SHORTEST) drop.add(id); }
        for (String id : drop) { trips.remove(id); file(id, "json").delete(); }
        return news;
    }
    private synchronized String next() {
        String best = null; long at = -1;
        for (Iterator<?> i = trips.keys(); i.hasNext(); ) { String id = (String) i.next(); JSONObject e = trips.optJSONObject(id); long t = e.optJSONObject("item").optLong("start"); if (e.optBoolean("need") && t > at) { at = t; best = id; } }
        return best;
    }
    private void copy(Pi pi, String id) throws IOException, JSONException {
        String d = pi.call("GET", "/api/trips/get?id=" + id, null, 60000), csv = pi.call("GET", "/api/trips/csv?id=" + id, null, 60000);
        write(id, "json", d); write(id, "csv", csv);
        if (new JSONObject(d).getJSONArray("track").length() > 2) write(id, "gpx", pi.call("GET", "/api/trips/gpx?id=" + id, null, 60000));
        synchronized (this) { JSONObject e = trips.optJSONObject(id); if (e == null) { for (String x : new String[] { "json", "csv", "gpx" }) file(id, x).delete(); return; } e.remove("need"); keep(); }
    }
    /** the trip so far, as if it ended here */
    private void live(Pi pi, String id) throws IOException, JSONException {
        String d = pi.call("GET", "/api/trips/get?id=" + id, null, 60000); JSONObject r = new JSONObject(d), s = r.getJSONObject("summary"), i = new JSONObject(s.toString()), g = r.optJSONObject("grades"), top = s.getJSONObject("stats").optJSONObject("speedTop");
        i.remove("stats"); if (top != null) i.put("max", top.get("max"));
        if (g != null) i.put("grades", new JSONObject().put("mark", g.opt("mark")).put("grade", g.opt("grade")).put("alerts", g.getJSONArray("alerts").length()));
        write(id, "json", d); synchronized (this) { trips.put(id, new JSONObject().put("item", i).put("key", "").put("part", true)); keep(); }
    }

    /* ---------- files ---------- */
    private File file(String id, String kind) { if (!id.matches("[a-z0-9-]{1,60}")) throw new IllegalArgumentException("no such trip"); return new File(dir, id + "." + kind + ".gz"); }
    private boolean has(String id, String kind) { return id.matches("[a-z0-9-]{1,60}") && file(id, kind).exists(); }
    private final Set<String> fine = new HashSet<String>();
    /** both files there, and readable to the end: checked once a run */
    private boolean whole(String id) {
        if (fine.contains(id)) return true;
        try { new JSONObject(new String(read(id, "json"), "UTF-8")); if (!has(id, "csv")) return false; read(id, "csv"); fine.add(id); return true; } catch (IOException e) { return false; } catch (JSONException e) { return false; }
    }
    byte[] read(String id, String kind) throws IOException { return bytes(new GZIPInputStream(new FileInputStream(file(id, kind)))); }
    /** a trip's spreadsheet or track, from the phone or else the Pi */
    byte[] export(Pi pi, String id, String kind) throws IOException {
        if (has(id, kind)) return read(id, kind);
        if (pi == null) throw new IOException("the full file comes from the HUD, the next time it's connected");
        return pi.call("GET", "/api/trips/" + kind + "?id=" + id, null, 60000).getBytes("UTF-8");
    }
    private void write(String id, String kind, String text) throws IOException { put(file(id, kind), text, true); }
    private void keep() throws IOException { try { put(new File(dir, "index.json"), new JSONObject().put("trips", trips).put("todo", todo).put("rev", rev).put("care", care).toString(), false); } catch (JSONException e) { throw new IOException(e.getMessage()); } }
    private static void put(File f, String text, boolean zip) throws IOException {
        File p = new File(f.getPath() + ".part"); FileOutputStream o = new FileOutputStream(p);
        try { OutputStream z = zip ? new GZIPOutputStream(o) : o; z.write(text.getBytes("UTF-8")); if (zip) ((GZIPOutputStream) z).finish(); o.getFD().sync(); } finally { o.close(); }
        if (!p.renameTo(f)) throw new IOException("can't save " + f.getName());
    }
    private static byte[] bytes(InputStream in) throws IOException { try { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); return o.toByteArray(); } finally { in.close(); } }
}
