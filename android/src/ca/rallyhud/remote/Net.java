package ca.rallyhud.remote;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;

/** The phone's way to the internet: the connection it uses now if that really gets there, else mobile data. The car's Wi-Fi often has none. */
final class Net {
    private static Network mobile; private static ConnectivityManager.NetworkCallback ask;
    private static synchronized Network pick(Context c) throws IOException {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE); Network n = cm.getActiveNetwork(); NetworkCapabilities k = n == null ? null : cm.getNetworkCapabilities(n);
        if (k != null && k.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && k.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return n;
        if (ask == null) {
            ask = new ConnectivityManager.NetworkCallback() { @Override public void onAvailable(Network x) { synchronized (Net.class) { mobile = x; Net.class.notifyAll(); } } @Override public void onLost(Network x) { synchronized (Net.class) { if (x.equals(mobile)) mobile = null; } } };
            try { cm.requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), ask); } catch (RuntimeException e) { ask = null; }
        }
        try { for (int i = 0; mobile == null && i < 10; i++) Net.class.wait(1000); } catch (InterruptedException e) { /* as it is */ }
        if (mobile == null) throw new IOException("the phone has no internet right now"); return mobile;
    }
    /** done with it: mobile data may rest again */
    static synchronized void rest(Context c) { if (ask != null) { try { ((ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE)).unregisterNetworkCallback(ask); } catch (RuntimeException e) { /* gone */ } ask = null; mobile = null; } }
    static Socket dial(Context c, String host, int port) throws IOException { Network n = pick(c); Socket s = n.getSocketFactory().createSocket(); try { s.connect(new InetSocketAddress(n.getByName(host), port), 12000); s.setTcpNoDelay(true); return s; } catch (IOException e) { s.close(); throw e; } }
    static String get(Context c, String url, int most) throws IOException {
        HttpURLConnection h = (HttpURLConnection) pick(c).openConnection(new URL(url));
        try {
            h.setConnectTimeout(10000); h.setReadTimeout(15000); h.setUseCaches(false); if (h.getResponseCode() != 200) throw new IOException("GitHub answered " + h.getResponseCode());
            InputStream in = h.getInputStream(); ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; for (int n; o.size() < most && (n = in.read(b)) > 0; ) o.write(b, 0, n); return o.toString("UTF-8");
        } finally { h.disconnect(); }
    }
}
