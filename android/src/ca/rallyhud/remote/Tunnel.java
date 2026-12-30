package ca.rallyhud.remote;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

/** The HUD's commands over one Bluetooth connection. The other end is server/phone/bt_link.py, which explains the frames. Plain Java, for tests. */
public class Tunnel {
    private static final int MORE = 0x8000, OPEN = 0x4000, DATA = 0x2000, CLOSE = 0x1000, PING = 0x0800, PIECE = 8192, STEP = 3 * PIECE;
    private static final byte[] NOTHING = new byte[0];
    private final Map<Integer, LinkedBlockingQueue<byte[]>> pipes = new HashMap<Integer, LinkedBlockingQueue<byte[]>>();
    private static final class Msg { int status; byte[] data; }
    private static final class Wait { volatile boolean stays; final ByteArrayOutputStream parts = new ByteArrayOutputStream(); final LinkedBlockingQueue<Msg> got = new LinkedBlockingQueue<Msg>(); }

    /** how the phone gets onto the internet, for a Pi that wants to update itself. It only ever reaches GitHub, over https */
    public interface Dialer { java.net.Socket dial(String host, int port) throws IOException; }
    public static volatile Dialer internet;
    static String REACH = "github.com:443";

    private final DataInputStream in;
    private final OutputStream out;
    private final Closeable socket;
    private final ReentrantLock turn = new ReentrantLock(true);        // fair: a position gets in between the pieces of a map
    private final Map<Integer, Wait> waits = new HashMap<Integer, Wait>();
    private int ids;
    private volatile boolean alive = true;
    private volatile long heard = System.nanoTime(), answered = System.nanoTime();
    /** why it ended, for the app's screen */
    public volatile String why = "";
    private static final int DEAF = 40;                                 // seconds without an answer to a sign of life, though other things still come in: the Pi can't hear us
    /** pieces that went missing on the way here */
    public volatile int lost;
    private static final int QUIET = 20;                                // seconds without a sign of life: the line is dead

    public Tunnel(InputStream in, OutputStream out, Closeable socket) {
        this.in = new DataInputStream(in); this.out = out; this.socket = socket;
        Thread t = new Thread("tunnel") { @Override public void run() { read(); } }; t.setDaemon(true); t.start();
        // one asks for a sign of life every 5 s, the other only watches: a write to a dead line can hang the first one
        Thread p = new Thread("ping") { @Override public void run() { try { while (alive) { ping(4000); Thread.sleep(5000); } } catch (IOException e) { /* closed */ } catch (InterruptedException e) { /* same */ } } }; p.setDaemon(true); p.start();
        Thread d = new Thread("watch") { @Override public void run() { try { while (alive) { Thread.sleep(1000); if (System.nanoTime() - heard > QUIET * 1000000000L) end("no answer for " + QUIET + " s"); else if (System.nanoTime() - answered > DEAF * 1000000000L) end("the HUD couldn't hear the phone any more"); } } catch (InterruptedException e) { /* never */ } } }; d.setDaemon(true); d.start();
    }
    private void end(String w) { if (alive && why.isEmpty()) why = w; close(); }
    /** there and back; false if it took too long. The Pi answers in order, so everything sent before this has arrived */
    private boolean ping(int timeout) throws IOException, InterruptedException {
        Wait w = new Wait(); int id; synchronized (waits) { id = ++ids; waits.put(id, w); }
        try { frame(id, PING, NOTHING, 0, 0); return w.got.poll(timeout, TimeUnit.MILLISECONDS) != null; } finally { forget(id); }
    }
    public boolean alive() { return alive; }
    /** seconds since the Pi last said anything; it's asked every 5 */
    public int silent() { return (int) ((System.nanoTime() - heard) / 1000000000L); }
    public void close() {
        alive = false;
        // Android's close() can hang on a line that broke while it was busy: whoever waits for this tunnel must not wait for that
        Thread t = new Thread("close") { @Override public void run() { try { socket.close(); } catch (IOException e) { /* closed */ } } }; t.setDaemon(true); t.start();
        synchronized (waits) { for (Wait w : waits.values()) w.got.add(new Msg()); waits.clear(); waits.notifyAll(); }
        synchronized (pipes) { for (LinkedBlockingQueue<byte[]> q : pipes.values()) q.add(NOTHING); pipes.clear(); }
    }
    /** blocks until the connection is gone */
    public void join() throws InterruptedException { synchronized (waits) { while (alive) waits.wait(5000); } }

    private void read() {
        try {
            while (alive) {
                byte[] h = new byte[8]; in.readFully(h); boolean gap = false;
                // a piece can go missing on the way (bt_link.py says why): then this isn't a header, and the next real one is further on
                while (!good(h)) { gap = true; System.arraycopy(h, 1, h, 0, 7); h[7] = in.readByte(); }
                if (gap) { lost++; startOver(); giveUp(); }
                int id = num(h, 0) << 16 | num(h, 2), f = num(h, 4), n = num(h, 6); byte[] b = new byte[n]; in.readFully(b); heard = System.nanoTime(); if (f == PING) answered = heard;
                if (id == 0) { giveUp(); continue; }
                if ((f & OPEN) != 0) { if (id < 0) way(id, new String(b, "US-ASCII")); continue; }
                if ((f & (DATA | CLOSE)) != 0) { synchronized (pipes) { LinkedBlockingQueue<byte[]> q = pipes.get(id); if (q != null) q.add((f & DATA) != 0 ? b : NOTHING); } continue; }
                Wait w; synchronized (waits) { w = waits.get(id); }
                if (w == null) continue;                                    // an answer nobody waits for any more
                w.parts.write(b, 0, n);
                if ((f & MORE) != 0) continue;
                Msg m = new Msg(); m.status = f & ~MORE; m.data = w.parts.toByteArray(); w.parts.reset(); w.got.add(m);
            }
        } catch (IOException e) { end("Bluetooth dropped (" + e.getMessage() + ")"); }
        close();
    }
    private static int num(byte[] b, int at) { return (b[at] & 255) << 8 | b[at + 1] & 255; }
    private boolean good(byte[] h) {
        int id = num(h, 0) << 16 | num(h, 2), f = num(h, 4), n = num(h, 6), s = f & ~MORE;
        if (n > PIECE) return false;
        if (id < 0) { int k = id & 0x7fffffff; if (f == OPEN && n < 100 && k > theirs && k <= theirs + 1000) { theirs = k; return true; } return k > 0 && k <= theirs && (f == DATA && n > 0 || f == CLOSE && n == 0); }       // also for one that just ended here
        if (id == 0) return f == 3 && n == 0;
        int top; synchronized (waits) { top = ids; }
        return id <= top && ((f == PING || f == CLOSE) && n == 0 || f == DATA && n > 0 || s == 1 || s >= 200 && s < 600);
    }
    private int theirs;                                             // the highest number the Pi used for a connection of its own
    /** what was half here is worthless now */
    private void startOver() {
        synchronized (waits) { for (Wait w : waits.values()) w.parts.reset(); }
        synchronized (pipes) { for (Map.Entry<Integer, LinkedBlockingQueue<byte[]>> e : pipes.entrySet()) if (!shells.contains(e.getKey())) e.getValue().add(NOTHING); }
    }
    /** the Pi says that something from us went missing: questions that are waiting may never get their answer. Better to ask again than to wait */
    private void giveUp() { synchronized (waits) { for (Wait w : waits.values()) if (!w.stays) { Msg m = new Msg(); m.status = -1; w.got.add(m); } } }
    private int send(String method, String path, String body, Wait w) throws IOException {
        ByteArrayOutputStream z = new ByteArrayOutputStream(); GZIPOutputStream g = new GZIPOutputStream(z); g.write((method + " " + path + "\n" + (body == null ? "" : body)).getBytes("UTF-8")); g.close();
        byte[] d = z.toByteArray(); int id; synchronized (waits) { id = ++ids; waits.put(id, w); }
        for (int at = 0; at < d.length; at += PIECE) {
            int n = Math.min(PIECE, d.length - at); frame(id, at + n < d.length ? MORE : 0, d, at, n);
            // Android's Bluetooth takes in hundreds of KB at once, and a position would wait behind all of it: let this much arrive first
            if (d.length > STEP && (at / PIECE) % 3 == 2) try { ping(20000); } catch (InterruptedException e) { throw new IOException("interrupted"); }
        }
        return id;
    }
    private void frame(int id, int f, byte[] d, int at, int n) throws IOException {
            byte[] b = new byte[8 + n];
            b[0] = (byte) (id >> 24); b[1] = (byte) (id >> 16); b[2] = (byte) (id >> 8); b[3] = (byte) id; b[4] = (byte) (f >> 8); b[5] = (byte) f; b[6] = (byte) (n >> 8); b[7] = (byte) n;
            System.arraycopy(d, at, b, 8, n);
            turn.lock(); try { if (!alive) throw new IOException("Bluetooth closed"); out.write(b); out.flush(); } catch (IOException e) { end("couldn't send (" + e.getMessage() + ")"); throw e; } finally { turn.unlock(); }
    }
    /** joins a connection on this phone to the HUD's web server, until either side ends it */
    public void pipe(final InputStream from, final OutputStream to, final Closeable end) throws IOException {
        final LinkedBlockingQueue<byte[]> q = new LinkedBlockingQueue<byte[]>(); final int id; synchronized (waits) { id = ++ids; }
        synchronized (pipes) { if (!alive) throw new IOException("Bluetooth closed"); pipes.put(id, q); }
        frame(id, OPEN, NOTHING, 0, 0); carry(id, q, from, to, end);
    }
    /** the Pi asks for a connection to the internet: the bytes go through, and nothing here looks at them */
    private void way(final int id, final String where) {
        final LinkedBlockingQueue<byte[]> q = new LinkedBlockingQueue<byte[]>(); synchronized (pipes) { if (!alive || pipes.size() > 20) return; pipes.put(id, q); }
        Thread t = new Thread("way out") { @Override public void run() {
            java.net.Socket s = null; Dialer d = internet;
            try {
                if (d == null || !where.equals(REACH)) throw new IOException("not allowed");
                s = d.dial(where.substring(0, where.indexOf(':')), Integer.parseInt(where.substring(where.indexOf(':') + 1))); frame(id, OPEN, NOTHING, 0, 0); carry(id, q, s.getInputStream(), s.getOutputStream(), s);
            } catch (IOException e) { synchronized (pipes) { pipes.remove(id); } try { frame(id, CLOSE, NOTHING, 0, 0); } catch (IOException x) { /* gone */ } }
            if (s != null) try { s.close(); } catch (IOException e) { /* closed */ }
        } }; t.setDaemon(true); t.start();
    }
    private void carry(int id, final LinkedBlockingQueue<byte[]> q, final InputStream from, final OutputStream to, final Closeable end) throws IOException {
        Thread t = new Thread("page") { @Override public void run() {
            try { while (true) { byte[] b = q.take(); if (b.length == 0) break; to.write(b); to.flush(); } } catch (IOException e) { /* the page went */ } catch (InterruptedException e) { /* same */ }
            try { end.close(); } catch (IOException e) { /* closed */ }
        } }; t.setDaemon(true); t.start();
        // like a map in send(): let what's on its way arrive before sending much more, so positions still get through
        try { byte[] b = new byte[PIECE]; int sent = 0; for (int n; (n = from.read(b)) > 0; ) { frame(id, DATA, b, 0, n); sent += n; if (sent > STEP) { ping(20000); sent = 0; } } } catch (IOException e) { /* closed */ } catch (InterruptedException e) { /* never */ }
        synchronized (pipes) { pipes.remove(id); } q.add(NOTHING);
        frame(id, CLOSE, NOTHING, 0, 0);
    }
    /* ---------- a terminal on the Pi: a real ssh login there, so it asks for the Pi's password (server/phone/bt_link.py) ---------- */
    private final java.util.Set<Integer> shells = java.util.Collections.synchronizedSet(new java.util.HashSet<Integer>());
    /** what the Pi writes goes to `to`, until `end`. Returns its number, for type() and the others */
    public int shell(int cols, int rows, final OutputStream to, final Closeable end) throws IOException {
        final LinkedBlockingQueue<byte[]> q = new LinkedBlockingQueue<byte[]>(); final int id; synchronized (waits) { id = ++ids; }
        synchronized (pipes) { if (!alive) throw new IOException("Bluetooth closed"); pipes.put(id, q); } shells.add(id);
        Thread t = new Thread("shell") { @Override public void run() {
            try { while (true) { byte[] b = q.take(); if (b.length == 0) break; to.write(b); } } catch (IOException e) { /* the page went */ } catch (InterruptedException e) { /* never */ }
            synchronized (pipes) { pipes.remove(id); } shells.remove(id); try { end.close(); } catch (IOException e) { /* gone */ }
        } }; t.setDaemon(true); t.start();
        ask(id, "shell", cols, rows); return id;
    }
    /** the screen turned */
    public void size(int id, int cols, int rows) throws IOException { ask(id, "size", cols, rows); }
    private void ask(int id, String what, int cols, int rows) throws IOException { byte[] b = (what + " " + cols + "x" + rows).getBytes("US-ASCII"); frame(id, OPEN, b, 0, b.length); }
    public void type(int id, byte[] b) throws IOException { for (int at = 0; at < b.length; at += PIECE) frame(id, DATA, b, at, Math.min(PIECE, b.length - at)); }
    public void hang(int id) throws IOException { frame(id, CLOSE, NOTHING, 0, 0); }
    private void forget(int id) { synchronized (waits) { waits.remove(id); } }

    public String call(String method, String path, String body, int timeout) throws IOException {
        Wait w = new Wait(); int id = send(method, path, body, w); Msg m;
        try { m = w.got.poll(timeout, TimeUnit.MILLISECONDS); } catch (InterruptedException e) { throw new IOException("interrupted"); } finally { forget(id); }
        if (m == null) throw new IOException("no answer in time");              // slow, not gone: the watcher decides that
        if (m.data == null) throw new IOException(m.status == -1 ? "it got lost on the way" : "Bluetooth closed");
        if (m.status != 200) throw new IOException("the HUD answered " + m.status);
        InputStream z = new GZIPInputStream(new ByteArrayInputStream(m.data)); ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192];
        for (int n; (n = z.read(b)) > 0; ) o.write(b, 0, n);
        return o.toString("UTF-8");
    }

    /** the co-driver, in 8-bit sound; the Pi sends an empty call every 4 seconds, so silence means the line is dead */
    public void listen(HudClient.Ear ear) throws IOException {
        Wait w = new Wait(); w.stays = true; int id = send("GET", "/api/rally/calls?ulaw=1", null, w);
        try {
            while (true) {
                Msg m = w.got.poll(40, TimeUnit.SECONDS);
                if (m == null) { end("the co-driver went quiet"); throw new IOException("Bluetooth went quiet"); }
                if (m.data == null) throw new IOException("Bluetooth closed");
                if (m.status != 1) throw new IOException("the HUD answered " + m.status);
                DataInputStream d = new DataInputStream(new ByteArrayInputStream(m.data)); boolean urgent = d.readInt() == 1; int rate = d.readInt(), n = d.readInt();
                if (n > 0 && n == m.data.length - 12) ear.hear(urgent, rate, unpack(m.data, 12, n));
            }
        } catch (InterruptedException e) { throw new IOException("interrupted"); } finally { forget(id); }
    }
    private static final short[] LOUD = new short[256];
    static { for (int i = 0; i < 256; i++) { double u = i / 127.5 - 1; LOUD[i] = (short) Math.round(Math.signum(u) * (Math.pow(256, Math.abs(u)) - 1) / 255 * 32000); } }
    static byte[] unpack(byte[] b, int at, int n) { byte[] o = new byte[n * 2]; for (int i = 0; i < n; i++) { short s = LOUD[b[at + i] & 255]; o[i * 2] = (byte) s; o[i * 2 + 1] = (byte) (s >> 8); } return o; }
}
