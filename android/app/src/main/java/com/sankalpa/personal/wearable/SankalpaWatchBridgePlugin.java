package com.sankalpa.personal.wearable;

import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.wearable.Wearable;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "SankalpaWatchBridge")
public class SankalpaWatchBridgePlugin extends Plugin {
    private static final String TAG = "SankalpaWatchBridge";

    private static volatile boolean isResumed = false;
    private static volatile SankalpaWatchBridgePlugin activeInstance = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        Log.i(TAG, "SankalpaWatchBridgePlugin loaded");
    }

    public static void setAppResumed(boolean resumed) {
        isResumed = resumed;
        Log.d(TAG, "setAppResumed: " + resumed);
    }

    public static boolean isAppResumed() {
        return isResumed && activeInstance != null;
    }

    public static boolean isForegroundActive() {
        return isAppResumed();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        isResumed = true;
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        isResumed = false;
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        isResumed = false;
        if (activeInstance == this) {
            activeInstance = null;
        }
    }

    /**
     * Called by SankalpaWearableListenerService when a watch message arrives.
     * Forwards the message to the React/TypeScript runtime via notifyListeners.
     */
    public static boolean handleIncomingWatchMessage(String nodeId, String path, String rawJson) {
        SankalpaWatchBridgePlugin instance = activeInstance;
        if (instance == null || !isResumed) {
            return false;
        }

        try {
            JSObject eventData = new JSObject();
            eventData.put("nodeId", nodeId);
            eventData.put("path", path);
            eventData.put("rawJson", rawJson);

            instance.notifyListeners("watchMessage", eventData);
            return true;
        } catch (Exception e) {
            Log.e(TAG, "Error notifying listeners of watch message", e);
            return false;
        }
    }

    /**
     * Checks if the phone app is currently in the active foreground state.
     */
    @PluginMethod
    public void isForeground(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("isForeground", isAppResumed());
        call.resolve(ret);
    }

    /**
     * Sends a response JSON packet back to the watch over the Wearable Data Layer MessageClient.
     */
    @PluginMethod
    public void sendWatchResponse(PluginCall call) {
        String nodeId = call.getString("nodeId");
        String path = call.getString("path");
        String responseJson = call.getString("responseJson");

        if (nodeId == null || path == null || responseJson == null) {
            call.reject("nodeId, path, and responseJson are required");
            return;
        }

        try {
            byte[] payload = responseJson.getBytes(StandardCharsets.UTF_8);
            Task<Integer> sendTask = Wearable.getMessageClient(getContext()).sendMessage(nodeId, path, payload);

            sendTask.addOnSuccessListener(messageId -> {
                Log.d(TAG, "Sent response to watch node " + nodeId + " path " + path);
                JSObject res = new JSObject();
                res.put("success", true);
                res.put("messageId", messageId);
                call.resolve(res);
            });

            sendTask.addOnFailureListener(e -> {
                Log.e(TAG, "Failed to send response to watch node " + nodeId, e);
                call.reject("Failed to send message: " + e.getMessage());
            });
        } catch (Exception e) {
            Log.e(TAG, "Exception during sendWatchResponse", e);
            call.reject("Exception sending message: " + e.getMessage());
        }
    }
}
