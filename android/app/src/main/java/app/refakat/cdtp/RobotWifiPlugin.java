package app.refakat.cdtp;

import android.content.Context;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.PowerManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Reads the robot's status page over its own Wi-Fi, which has no internet.
 * Two things make that hard on Android: requests may be sent over mobile data instead, and Android 17
 * silently drops an app's traffic to devices on the same Wi-Fi until the user allows "Nearby devices".
 */
@CapacitorPlugin(
    name = "RobotWifi",
    permissions = @Permission(alias = RobotWifiPlugin.LAN, strings = { RobotWifiPlugin.LAN_PERMISSION })
)
public class RobotWifiPlugin extends Plugin {

    static final String LAN = "localNetwork";
    static final String LAN_PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK";
    private static final int ANDROID_17 = 37;
    private static final String HOST = "192.168.4.1";

    private final ExecutorService worker = Executors.newCachedThreadPool();

    @PluginMethod
    public void allow(PluginCall call) {
        if (allowed()) answer(call);
        else requestPermissionForAlias(LAN, call, "answer");
    }

    @PermissionCallback
    private void answer(PluginCall call) {
        JSObject result = new JSObject();
        result.put("allowed", allowed());
        call.resolve(result);
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < ANDROID_17 || getPermissionState(LAN) == PermissionState.GRANTED;
    }

    /** One status answer. With direct = false the request is tied to the Wi-Fi network, otherwise Android picks the route. */
    @PluginMethod
    public void read(PluginCall call) {
        final boolean direct = Boolean.TRUE.equals(call.getBoolean("direct", false));
        final int connectMs = call.getInt("connectMs", 2500);
        final int readMs = call.getInt("readMs", 6500);
        worker.execute(() -> {
            HttpURLConnection c = null;
            try {
                Network wifi = direct ? null : wifi();
                URL url = new URL("http://" + HOST + "/s");
                c = (HttpURLConnection) (wifi == null ? url.openConnection() : wifi.openConnection(url));
                c.setConnectTimeout(connectMs);
                c.setReadTimeout(readMs);
                c.setUseCaches(false);
                c.setRequestProperty("Connection", "close");
                int status = c.getResponseCode();
                if (status != 200) throw new Exception("HTTP " + status);
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] part = new byte[1024];
                    for (int n; (n = in.read(part)) > 0 && body.size() < 65536; ) body.write(part, 0, n);
                }
                JSObject result = new JSObject();
                result.put("text", body.toString("UTF-8"));
                call.resolve(result);
            } catch (Exception e) {
                call.reject(reason(e));
            } finally {
                if (c != null) c.disconnect();
            }
        });
    }

    /**
     * Short text that tells why the robot cannot be reached. Port 81 is closed on the robot: "refused" there proves
     * that packets reach the robot and come back, so a silent port 80 then means that the robot's server is stuck.
     */
    @PluginMethod
    public void diagnose(PluginCall call) {
        worker.execute(() -> {
            StringBuilder s = new StringBuilder();
            Context app = getContext();
            ConnectivityManager net = app.getSystemService(ConnectivityManager.class);
            PowerManager power = app.getSystemService(PowerManager.class);
            s.append(Build.MANUFACTURER).append(' ').append(Build.MODEL).append(", Android ").append(Build.VERSION.RELEASE).append(" (").append(Build.VERSION.SDK_INT).append(')');
            boolean lan = app.checkSelfPermission(LAN_PERMISSION) == PackageManager.PERMISSION_GRANTED;
            s.append("\nLAN ").append(Build.VERSION.SDK_INT < ANDROID_17 ? "n/a" : lan ? "ok" : "BLOCKED").append(", power save ").append(power.isPowerSaveMode() ? "on" : "off");
            Network active = net.getActiveNetwork();
            for (Network n : net.getAllNetworks()) {
                NetworkCapabilities c = net.getNetworkCapabilities(n);
                if (c == null) continue;
                s.append('\n').append(n.equals(active) ? "* " : "- ");
                s.append(c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ? "VPN" : c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "Wi-Fi" : c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "mobile" : "other");
                LinkProperties link = net.getLinkProperties(n);
                if (link != null) for (LinkAddress a : link.getLinkAddresses()) if (a.getAddress().getAddress().length == 4) s.append(' ').append(a);
            }
            Network wifi = wifi();
            s.append("\n80 Wi-Fi: ").append(knock(wifi, 80));
            s.append("\n80 direct: ").append(knock(null, 80));
            s.append("\n81 Wi-Fi: ").append(knock(wifi, 81));
            JSObject result = new JSObject();
            result.put("text", s.toString());
            call.resolve(result);
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
        super.handleOnDestroy();
    }

    private String knock(Network via, int port) {
        long start = System.currentTimeMillis();
        try (Socket socket = via == null ? new Socket() : via.getSocketFactory().createSocket()) {
            socket.connect(new InetSocketAddress(HOST, port), 2500);
            return "ok, " + (System.currentTimeMillis() - start) + " ms";
        } catch (Exception e) {
            String m = reason(e);
            return m.contains("ECONNREFUSED") ? "refused, " + (System.currentTimeMillis() - start) + " ms" : m;
        }
    }

    /** The robot's Wi-Fi if the phone is on it, otherwise any Wi-Fi. */
    private Network wifi() {
        ConnectivityManager net = getContext().getSystemService(ConnectivityManager.class);
        Network any = null;
        for (Network n : net.getAllNetworks()) {
            NetworkCapabilities c = net.getNetworkCapabilities(n);
            if (c == null || !c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
            any = n;
            LinkProperties link = net.getLinkProperties(n);
            if (link != null) for (LinkAddress a : link.getLinkAddresses()) if (a.toString().startsWith("192.168.4.")) return n;
        }
        return any;
    }

    private static String reason(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }
}
