package app.refakat.cdtp;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Android 17 silently drops an app's traffic to devices on the same Wi-Fi until the user allows it
 * (shown as "Nearby devices"). This asks for it before the robot is contacted.
 */
@CapacitorPlugin(
    name = "RobotWifi",
    permissions = @Permission(alias = RobotWifiPlugin.LAN, strings = { "android.permission.ACCESS_LOCAL_NETWORK" })
)
public class RobotWifiPlugin extends Plugin {

    static final String LAN = "localNetwork";
    private static final int ANDROID_17 = 37;

    @PluginMethod
    public void allow(PluginCall call) {
        if (allowed()) answer(call);
        else requestPermissionForAlias(LAN, call, "answer");
    }

    @PermissionCallback
    private void answer(PluginCall call) {
        JSObject result = new JSObject();
        result.put("allowed", allowed());
        result.put("android", Build.VERSION.RELEASE);
        call.resolve(result);
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < ANDROID_17 || getPermissionState(LAN) == PermissionState.GRANTED;
    }
}
