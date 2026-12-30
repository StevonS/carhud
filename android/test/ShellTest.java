import ca.rallyhud.remote.*;
import java.io.*;
import java.net.*;

/** ShellTest TUNNELPORT: opens the terminal over the app's own tunnel and hangs up again (whatever ssh says is fine) */
public class ShellTest {
    public static void main(String[] a) throws Exception {
        Socket s = new Socket("127.0.0.1", Integer.parseInt(a[0])); Tunnel t = new Tunnel(s.getInputStream(), s.getOutputStream(), s);
        final ByteArrayOutputStream out = new ByteArrayOutputStream(); final boolean[] end = new boolean[1];
        int id = t.shell(80, 24, out, new Closeable() { public void close() { end[0] = true; } }); t.size(id, 100, 30); Thread.sleep(1500); t.type(id, "\r".getBytes());
        System.out.println("it says: " + out.toString().trim()); if (!end[0]) t.hang(id); Thread.sleep(1500);
        if (out.size() == 0 || !end[0] || !t.alive() || t.lost != 0) { System.out.println("FAILED"); System.exit(1); } System.out.println("ok  terminal opened and ended, the line is still up"); System.exit(0);
    }
}
