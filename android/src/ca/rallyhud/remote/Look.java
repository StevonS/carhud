package ca.rallyhud.remote;

import android.content.Context;

/** The app's colour schemes. The colours themselves are in web/css/app.css; the bars around the pages need theirs here. */
final class Look {
    static final String[] IDS = { "night", "rally", "carbon", "forest", "snow" };
    private static final int[] BACK = { 0xFF14202B, 0xFF0A1F5C, 0xFF141414, 0xFF14231C, 0xFFF4F6F8 };
    private static int at(Context c) { String s = c.getSharedPreferences("rallyhud", 0).getString("look", "night"); for (int i = 0; i < IDS.length; i++) if (IDS[i].equals(s)) return i; return 0; }
    static String id(Context c) { return IDS[at(c)]; }
    static int back(Context c) { return BACK[at(c)]; }
    static boolean light(Context c) { return "snow".equals(id(c)); }
    static void set(Context c, String id) { for (String s : IDS) if (s.equals(id)) c.getSharedPreferences("rallyhud", 0).edit().putString("look", id).apply(); }
    static String page(Context c, String name) { return "file:///android_asset/" + name + ".html?look=" + id(c); }
}
