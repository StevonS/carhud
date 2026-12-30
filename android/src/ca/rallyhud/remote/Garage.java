package ca.rallyhud.remote;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The car's upkeep, on the phone. The Garage page (garage.html and garage.js) works out what's needed and leaves its
 * answer in "next": when each thing is due. From that the home screen, the reminders and the car's screen can tell
 * what's due today without the page. Plain Java and org.json, so test/GarageTest.java can run it.
 */
final class Garage {
    private final File file;
    private JSONObject now;
    /** there is a file, but it can't be read: the page says so, and nothing overwrites it by itself */
    private boolean broken;

    Garage(File dir) {
        dir.mkdirs(); file = new File(dir, "garage.json");
        for (File f : new File[] { file, new File(dir, "garage.before.json") }) {
            if (!f.exists()) continue;
            try { now = check(read(new FileInputStream(f))); broken = false; return; } catch (IOException e) { broken = true; }
        }
    }
    private static JSONObject check(String s) throws IOException {
        try { JSONObject j = new JSONObject(s); if (j.optInt("v") == 1 && j.optJSONArray("log") != null && j.optJSONArray("odo") != null) return j; } catch (JSONException e) { /* below */ }
        throw new IOException("this isn't a garage");
    }
    /** for the page: everything, and the trips it adds to the odometer */
    synchronized String load(JSONArray drives) {
        try { return new JSONObject().put("garage", now == null ? JSONObject.NULL : now).put("drives", drives).put("broken", broken).toString(); } catch (JSONException e) { return "{}"; }
    }
    synchronized void save(String s) throws IOException {
        JSONObject j = check(s); File part = new File(file.getPath() + ".part"), before = new File(file.getParentFile(), "garage.before.json");
        FileOutputStream o = new FileOutputStream(part); try { o.write(s.getBytes("UTF-8")); o.getFD().sync(); } finally { o.close(); }
        if (broken && file.exists()) file.renameTo(new File(file.getParentFile(), "garage.unreadable.json")); else if (file.exists()) file.renameTo(before);
        if (!part.renameTo(file)) throw new IOException("the phone's storage said no");
        now = j; broken = false;
    }
    synchronized String text() { return now == null ? null : now.toString(); }

    /** the last reading, and the trips that began after it; -1 without a reading. As odometer() in garage.js */
    private int odometer(JSONArray drives) {
        double at = -1, km = -1;
        for (String list : new String[] { "odo", "log" }) { JSONArray a = now.optJSONArray(list); for (int i = 0; i < a.length(); i++) { JSONObject r = a.optJSONObject(i); if (r == null || r.isNull("km") || !r.has("km") || !r.has("at")) continue; double t = r.optDouble("at"), k = r.optDouble("km"); if (t > at || t == at && k > km) { at = t; km = k; } } }
        if (km < 0) return -1; double more = 0;
        for (int i = 0; i < drives.length(); i++) { JSONArray d = drives.optJSONArray(i); if (d != null && d.optDouble(0) > at) more += d.optDouble(1); }
        return (int) Math.round(km + more / 1000);
    }
    private static final class Item { JSONObject j; int level; double near; }
    /** { set, name, km, over, soon, first, items: [{ id, name, level: over|soon|ok, text, how, key }] }, the most urgent first */
    synchronized JSONObject summary(JSONArray drives, Date today) {
        JSONObject r = new JSONObject();
        try {
            JSONObject car = now == null ? null : now.optJSONObject("car"); if (car == null) return r.put("set", false);
            int km = odometer(drives), over = 0, soon = 0; JSONArray next = now.optJSONArray("next"), out = new JSONArray(); List<Item> all = new ArrayList<Item>();
            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd", Locale.US), nice = new SimpleDateFormat("d MMM yyyy", Locale.US); Date day = iso.parse(iso.format(today));
            for (int i = 0; next != null && i < next.length(); i++) {
                JSONObject n = next.optJSONObject(i); if (n == null) continue; boolean byKm = !n.isNull("km") && n.has("km") && km >= 0, byDay = n.optString("date").matches("\\d{4}-\\d\\d-\\d\\d"); if (!byKm && !byDay) continue;
                int left = byKm ? n.optInt("km") - km : Integer.MAX_VALUE; long days = byDay ? Math.round((iso.parse(n.getString("date")).getTime() - day.getTime()) / 864e5) : Long.MAX_VALUE;
                Item x = new Item(); x.level = left <= 0 || days <= 0 ? 0 : left <= n.optInt("soonKm") || days <= n.optInt("soonDays") ? 1 : 2; x.near = Math.min(byKm ? left / 40.0 : 1e9, byDay ? days : 1e9);
                String text = x.level == 0 ? "Due now" : (byKm ? "In " + num(left) + " km" : "") + (byDay ? (byKm ? " or by " : "By ") + nice.format(iso.parse(n.getString("date"))) : "");
                String level = x.level == 0 ? "over" : x.level == 1 ? "soon" : "ok"; if (x.level == 0) over++; else if (x.level == 1) soon++;
                x.j = new JSONObject().put("id", n.optString("id")).put("name", n.optString("name")).put("level", level).put("text", text).put("how", n.optString("how")).put("key", n.optString("id") + "|" + level + "|" + n.optString("km") + "|" + n.optString("date")); all.add(x);
            }
            Collections.sort(all, new Comparator<Item>() { @Override public int compare(Item a, Item b) { return a.level != b.level ? a.level - b.level : Double.compare(a.near, b.near); } });
            for (Item x : all) out.put(x.j);
            return r.put("set", true).put("name", car.optString("name")).put("km", km).put("over", over).put("soon", soon).put("items", out);
        } catch (JSONException e) { return new JSONObject(); } catch (ParseException e) { return new JSONObject(); }
    }
    static String num(int n) { return String.format(Locale.US, "%,d", n).replace(',', '\u00a0'); }
    static String read(java.io.InputStream in) throws IOException {
        try { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; for (int n; (n = in.read(b)) > 0; ) { o.write(b, 0, n); if (o.size() > 5000000) throw new IOException("too big"); } return o.toString("UTF-8"); } finally { in.close(); }
    }
}
