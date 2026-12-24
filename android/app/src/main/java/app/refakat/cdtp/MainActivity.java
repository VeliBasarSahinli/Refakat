package app.refakat.cdtp;

import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private ConnectivityManager net;

    /**
     * The robot's Wi-Fi has no internet, so Android may send the app's requests over mobile data instead.
     * The app never needs the internet: keep all of its traffic on Wi-Fi.
     */
    private final ConnectivityManager.NetworkCallback wifi = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network network) {
            net.bindProcessToNetwork(network);
        }

        @Override
        public void onLost(Network network) {
            net.bindProcessToNetwork(null);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(RobotWifiPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        net = getSystemService(ConnectivityManager.class);
        net.registerNetworkCallback(
            new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build(),
            wifi
        );
    }

    @Override
    public void onDestroy() {
        net.unregisterNetworkCallback(wifi);
        super.onDestroy();
    }
}
