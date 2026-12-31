package ca.rallyhud.remote;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * Buttons for Android Auto that don't "play". It only knows songs, which open its player and wait for music, and folders,
 * which open a list. So a button is a folder: opening it does the thing, and its list is the same buttons again.
 * A list can be asked for again (after a change, or when you go back to it), and that mustn't press the button twice: every
 * time a list is made, its buttons get new ids, and each id counts once.
 */
public final class Taps {
    public static final String GO = "go:";
    private final String born; private int n;
    private final LinkedHashSet<String> done = new LinkedHashSet<String>();
    private String last; private long lastAt;
    /** Android Auto looked into several folders at once, without anyone touching them: then folders can't be buttons */
    public boolean peeks;

    public Taps(long born) { this.born = Long.toString(born, 36); }
    /** a new list: its buttons' ids start with this */
    public synchronized String list() { return GO + born + "." + (++n) + ":"; }
    public static boolean is(String id) { return id.startsWith(GO); }
    public static String what(String id) { int i = id.indexOf(':', GO.length()); return i < 0 ? "" : id.substring(i + 1); }
    /** is this a touch, or the same list again? Ids from before the app restarted never count */
    public synchronized boolean touch(String id, long now) {
        if (!id.startsWith(GO + born + ".") || !done.add(id)) return false;
        if (last != null && !last.equals(id) && now - lastAt < 150) { peeks = true; last = id; lastAt = now; return false; }
        last = id; lastAt = now;
        while (done.size() > 300) done.remove(done.iterator().next());
        return true;
    }
    /** a moment later: is it still what was touched? */
    public synchronized boolean stands(String id) { return !peeks && id.equals(last); }
    /** the lists opened lately, newest last: they're out of date after a change */
    public synchronized List<String> open() { List<String> l = new ArrayList<String>(done); return new ArrayList<String>(l.subList(Math.max(0, l.size() - 12), l.size())); }
}
