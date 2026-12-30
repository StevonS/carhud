package ca.rallyhud.remote;

import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;
import org.json.*;

/** GarageTest FOLDER FILE: FILE is what garage.js saved; checks that the app reads the same out of it */
public class GarageTest {
    static void ok(String what, boolean b) { System.out.println((b ? "ok      " : "FAILED  ") + what); if (!b) System.exit(1); }
    static JSONObject item(JSONObject s, String id) throws JSONException { JSONArray a = s.getJSONArray("items"); for (int i = 0; i < a.length(); i++) if (a.getJSONObject(i).getString("id").equals(id)) return a.getJSONObject(i); return null; }
    public static void main(String[] a) throws Exception {
        File d = new File(a[0]); Garage g = new Garage(d); JSONArray none = new JSONArray(); SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm"); Date t = f.parse("2026-12-29 23:30");
        ok("nothing yet", !g.summary(none, t).getBoolean("set") && new JSONObject(g.load(none)).isNull("garage"));
        String s = Garage.read(new FileInputStream(a[1])); g.save(s); g = new Garage(d); JSONObject r = g.summary(none, t);
        ok("saved, and there after a restart", r.getBoolean("set") && r.getInt("km") == 47000);
        ok("oil: " + item(r, "oil").getString("text"), item(r, "oil").getString("text").equals("In 9\u00a0500 km or by 1 Jun 2027") && item(r, "oil").getString("level").equals("ok"));
        r = g.summary(new JSONArray().put(new JSONArray().put(f.parse("2026-12-29 09:00").getTime()).put(8200400)), t);
        ok("a trip after the reading counts: " + r.getInt("km"), r.getInt("km") == 55200 && item(r, "oil").getString("level").equals("soon") && r.getJSONArray("items").getJSONObject(0).getString("id").equals("oil"));
        ok("over the date", item(g.summary(none, f.parse("2027-06-01 00:10")), "oil").getString("level").equals("over"));
        ok("a clock change doesn't lose a day", item(g.summary(none, f.parse("2027-05-31 23:50")), "oil").getString("level").equals("soon"));
        boolean no = false; try { g.save("{\"v\":2}"); } catch (IOException e) { no = true; } ok("rubbish isn't saved", no && g.text().equals(new JSONObject(s).toString()));
        g.save(s); FileWriter w = new FileWriter(new File(d, "garage.json")); w.write("{\"v\":1,\"od"); w.close(); ok("a half-written file: the one before it", new Garage(d).summary(none, t).getInt("km") == 47000);
        new File(d, "garage.before.json").delete(); g = new Garage(d); ok("none left: it says so", new JSONObject(g.load(none)).getBoolean("broken")); g.save(s); ok("  and keeps the unreadable one", new File(d, "garage.unreadable.json").exists() && new Garage(d).text() != null);
    }
}
