import ca.rallyhud.remote.Taps;

/** java TapsTest: a button on the car's screen counts once, however often Android Auto asks for its list */
public class TapsTest {
    static void check(boolean ok, String what) { if (!ok) { System.out.println("FAILED " + what); System.exit(1); } System.out.println("ok  " + what); }
    public static void main(String[] a) {
        Taps t = new Taps(1000); String tab = t.list(), map = tab + "map", eng = tab + "engine";
        check(Taps.is(map) && Taps.what(map).equals("map") && Taps.what(tab + "hud:eva").equals("hud:eva") && !Taps.is("tab_pages"), "what a button is for");
        check(t.touch(map, 5000) && t.stands(map), "a touch"); check(!t.touch(map, 5300) && !t.touch(map, 90000), "its list again: not a touch");
        String in = t.list(); check(t.touch(in + "map", 100000), "the same page from a newer list: a touch"); check(t.touch(in + "engine", 101000), "another one a second later"); check(!t.touch(map, 102000), "going back: nothing changes on the HUD");
        check(!new Taps(2000).touch(map, 1), "ids from before a restart"); check(t.open().contains(map) && !t.peeks, "knows which lists are open");
        Taps p = new Taps(3); String l = p.list(); boolean one = p.touch(l + "map", 10); p.touch(l + "engine", 12); p.touch(l + "grip", 13); check(one && !p.stands(l + "map") && p.peeks, "looking into all of them at once presses none");
        for (int i = 0; i < 1000; i++) t.touch(t.list() + "map", 200000 + i * 1000); check(t.open().size() == 12, "doesn't grow");
    }
}
