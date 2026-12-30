package ca.rallyhud.remote;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Where the phone was while the HUD couldn't hear it. Kept on the phone, also through a restart, and handed over at the
 * next connection, even days later: the HUD puts each second into the trip it belongs to. Plain Java, for tests.
 */
final class FixLog {
    private static final int MOST = 40000, AT_ONCE = 600;           // eleven hours; ten minutes at a time
    private final File file;
    private final List<String> all = new ArrayList<String>();

    FixLog(File f) {
        file = f; f.getParentFile().mkdirs();
        try { BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), "UTF-8")); try { for (String l; (l = r.readLine()) != null; ) if (l.matches("\\[\\d{13}(,(-?\\d+(\\.\\d+)?|null)){6}\\]")) all.add(l); } finally { r.close(); } } catch (IOException e) { /* none */ }
    }
    /** NaN for what isn't known. speed in km/h */
    synchronized void add(long time, double lat, double lon, double accuracy, double speed, double heading, double alt) {
        String l = String.format(Locale.US, "[%d,%.6f,%.6f,%s,%s,%s,%s]", time, lat, lon, n(accuracy), n(speed), n(heading), n(alt));
        if (!all.isEmpty() && all.get(all.size() - 1).startsWith("[" + time + ",")) return;
        all.add(l); if (all.size() > MOST) { all.subList(0, MOST / 10).clear(); rewrite(); return; }
        try { FileOutputStream o = new FileOutputStream(file, true); try { o.write((l + "\n").getBytes("UTF-8")); } finally { o.close(); } } catch (IOException e) { /* still in memory */ }
    }
    private static String n(double d) { return Double.isNaN(d) || Double.isInfinite(d) ? "null" : String.format(Locale.US, "%.1f", d); }
    synchronized int size() { return all.size(); }
    /** hands over the oldest piece; true if there was one. Only forgotten once the HUD has it */
    boolean send(TripStore.Pi pi) throws IOException {
        List<String> part; synchronized (this) { part = new ArrayList<String>(all.subList(0, Math.min(AT_ONCE, all.size()))); }
        if (part.isEmpty()) return false;
        StringBuilder b = new StringBuilder("{\"now\":" + System.currentTimeMillis() + ",\"fixes\":["); for (int i = 0; i < part.size(); i++) b.append(i > 0 ? "," : "").append(part.get(i));
        // 400: the HUD doesn't record trips. An older HUD says 403 or 404, and gets it after its update
        try { pi.call("POST", "/api/phone/track", b.append("]}").toString(), 60000); } catch (IOException e) { if (!String.valueOf(e.getMessage()).endsWith("answered 400")) throw e; }
        synchronized (this) { all.subList(0, Math.min(part.size(), all.size())).clear(); rewrite(); }
        return true;
    }
    private void rewrite() {
        if (all.isEmpty()) { file.delete(); return; }
        File p = new File(file.getPath() + ".part");
        try { FileOutputStream o = new FileOutputStream(p); try { StringBuilder b = new StringBuilder(); for (String l : all) b.append(l).append('\n'); o.write(b.toString().getBytes("UTF-8")); o.getFD().sync(); } finally { o.close(); } p.renameTo(file); } catch (IOException e) { /* the old file: sent twice does no harm */ }
    }
}
