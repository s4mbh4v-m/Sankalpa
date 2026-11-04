package com.sankalpa.personal.wearable;

import android.util.Log;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.Wearable;
import com.google.android.gms.wearable.WearableListenerService;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class SankalpaWearableListenerService extends WearableListenerService {
    private static final String TAG = "SankalpaWearListener";

    @Override
    public void onMessageReceived(MessageEvent messageEvent) {
        String path = messageEvent.getPath();
        if (path == null || !path.startsWith("/sankalpa/")) {
            return;
        }

        byte[] rawData = messageEvent.getData();
        String jsonString = rawData != null ? new String(rawData, StandardCharsets.UTF_8) : "{}";
        String senderNodeId = messageEvent.getSourceNodeId();

        Log.d(TAG, "Received watch message on path: " + path + " from node: " + senderNodeId);

        // Check if phone app is actively resumed in foreground
        if (!SankalpaWatchBridgePlugin.isForegroundActive()) {
            Log.w(TAG, "Phone app is not active. Rejecting request with PHONE_APP_NOT_ACTIVE.");
            sendNotActiveErrorResponse(senderNodeId, path, jsonString);
            return;
        }

        // Active: forward to the Capacitor plugin instance
        boolean handled = SankalpaWatchBridgePlugin.handleIncomingWatchMessage(senderNodeId, path, jsonString);
        if (!handled) {
            Log.w(TAG, "Plugin was not ready to handle message. Rejecting request.");
            sendNotActiveErrorResponse(senderNodeId, path, jsonString);
        }
    }

    private void sendNotActiveErrorResponse(String nodeId, String requestPath, String requestJson) {
        try {
            String clientRequestId = "";
            int protocolVersion = 1;
            try {
                JSONObject reqObj = new JSONObject(requestJson);
                clientRequestId = reqObj.optString("clientRequestId", "");
                protocolVersion = reqObj.optInt("protocolVersion", 1);
            } catch (Exception ignored) {}

            String responsePath = getResponsePath(requestPath);

            JSONObject response = new JSONObject();
            response.put("protocolVersion", protocolVersion);
            response.put("messagePath", responsePath);
            response.put("clientRequestId", clientRequestId);
            response.put("status", "error");

            JSONObject error = new JSONObject();
            error.put("code", "PHONE_APP_NOT_ACTIVE");
            error.put("message", "SANKALPA phone app is not open. Please open SANKALPA on your phone to record.");
            response.put("error", error);

            byte[] payload = response.toString().getBytes(StandardCharsets.UTF_8);
            Wearable.getMessageClient(this).sendMessage(nodeId, responsePath, payload);
        } catch (Exception e) {
            Log.e(TAG, "Failed to send PHONE_APP_NOT_ACTIVE response", e);
        }
    }

    private String getResponsePath(String requestPath) {
        if ("/sankalpa/create_entry".equals(requestPath)) {
            return "/sankalpa/entry_response";
        } else if ("/sankalpa/get_configs".equals(requestPath)) {
            return "/sankalpa/configs_response";
        } else if ("/sankalpa/ping".equals(requestPath)) {
            return "/sankalpa/ping_response";
        }
        return requestPath + "_response";
    }
}
