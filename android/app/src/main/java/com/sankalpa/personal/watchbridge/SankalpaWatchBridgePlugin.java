package com.sankalpa.personal.watchbridge;

import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.wearable.MessageClient;
import com.google.android.gms.wearable.Wearable;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "SankalpaWatchBridge")
public class SankalpaWatchBridgePlugin extends Plugin {
    private static final String TAG = "SankalpaWatchPlugin";

    @Override
    public void load() {
        super.load();
        SankalpaWatchBridge.setPluginInstance(this);
        Log.d(TAG, "SankalpaWatchBridgePlugin loaded and registered");
    }

    @Override
    protected void handleOnDestroy() {
        SankalpaWatchBridge.clearPluginReference();
        super.handleOnDestroy();
    }

    /**
     * Called by SankalpaWatchBridge when a valid watch message arrives while the app is active.
     */
    public void notifyIncomingWatchMessage(String nodeId, String messagePath, String clientRequestId, String rawJson) {
        JSObject eventData = new JSObject();
        eventData.put("nodeId", nodeId);
        eventData.put("messagePath", messagePath);
        eventData.put("clientRequestId", clientRequestId);
        eventData.put("rawJson", rawJson);

        notifyListeners("watchMessage", eventData);
    }

    /**
     * Called from React to transmit a formatted response envelope back to the watch node.
     */
    @PluginMethod
    public void sendResponse(PluginCall call) {
        String nodeId = call.getString("nodeId");
        String messagePath = call.getString("messagePath");
        String responseJson = call.getString("responseJson");

        if (nodeId == null || messagePath == null || responseJson == null) {
            call.reject("nodeId, messagePath, and responseJson are required");
            return;
        }

        try {
            byte[] bytes = responseJson.getBytes(StandardCharsets.UTF_8);
            MessageClient client = Wearable.getMessageClient(getContext());

            client.sendMessage(nodeId, messagePath, bytes)
                .addOnSuccessListener(messageId -> {
                    JSObject ret = new JSObject();
                    ret.put("success", true);
                    ret.put("messageId", messageId);
                    call.resolve(ret);
                })
                .addOnFailureListener(e -> {
                    Log.e(TAG, "Failed to send response to watch node " + nodeId, e);
                    call.reject("Failed to transmit to watch: " + e.getMessage());
                });
        } catch (Exception e) {
            Log.e(TAG, "Exception transmitting response", e);
            call.reject("Transmission exception: " + e.getMessage());
        }
    }

    /**
     * Checks if the phone app is currently active in the foreground.
     */
    @PluginMethod
    public void isPhoneActive(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("active", SankalpaWatchBridge.isForegroundActive());
        call.resolve(ret);
    }
}
