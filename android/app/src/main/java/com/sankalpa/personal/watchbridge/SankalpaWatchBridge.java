package com.sankalpa.personal.watchbridge;

import android.content.Context;
import android.util.Log;
import com.google.android.gms.wearable.MessageClient;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.Wearable;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONException;
import org.json.JSONObject;

public class SankalpaWatchBridge {
    private static final String TAG = "SankalpaWatchBridge";
    public static final int SUPPORTED_PROTOCOL_VERSION = 1;

    public static final String PATH_GET_CONFIGS = "/sankalpa/get_configs";
    public static final String PATH_CONFIGS_RESPONSE = "/sankalpa/configs_response";
    public static final String PATH_CREATE_ENTRY = "/sankalpa/create_entry";
    public static final String PATH_ENTRY_RESPONSE = "/sankalpa/entry_response";

    private static final AtomicBoolean isForeground = new AtomicBoolean(false);
    private static final AtomicReference<SankalpaWatchBridgePlugin> pluginRef = new AtomicReference<>(null);

    public static void setForegroundActive(boolean active) {
        isForeground.set(active);
        Log.d(TAG, "Foreground state changed: " + active);
    }

    public static boolean isForegroundActive() {
        return isForeground.get();
    }

    public static void setPluginInstance(SankalpaWatchBridgePlugin plugin) {
        pluginRef.set(plugin);
    }

    public static void clearPluginReference() {
        pluginRef.set(null);
    }

    /**
     * Handles incoming message from Google Play Services Wearable.
     * Guaranteed to return an explicit response and never leave the watch hanging.
     */
    public static void handleIncomingMessage(Context context, MessageEvent messageEvent) {
        String path = messageEvent.getPath();
        String sourceNodeId = messageEvent.getSourceNodeId();
        byte[] data = messageEvent.getData();

        if (data == null || data.length == 0) {
            sendErrorResponse(context, sourceNodeId, getReturnPath(path), "unknown", "MALFORMED_REQUEST", "Empty message payload");
            return;
        }

        String rawJson = new String(data, StandardCharsets.UTF_8);
        String clientRequestId = "unknown";
        int protocolVersion = SUPPORTED_PROTOCOL_VERSION;

        try {
            JSONObject json = new JSONObject(rawJson);
            clientRequestId = json.optString("clientRequestId", "unknown");
            protocolVersion = json.optInt("protocolVersion", 1);
        } catch (JSONException e) {
            Log.e(TAG, "Malformed JSON received from watch: " + rawJson, e);
            sendErrorResponse(context, sourceNodeId, getReturnPath(path), clientRequestId, "MALFORMED_REQUEST", "Invalid JSON format");
            return;
        }

        // Protocol check
        if (protocolVersion > SUPPORTED_PROTOCOL_VERSION) {
            sendErrorResponse(
                context,
                sourceNodeId,
                getReturnPath(path),
                clientRequestId,
                "UNSUPPORTED_PROTOCOL",
                "App requires protocol version " + SUPPORTED_PROTOCOL_VERSION
            );
            return;
        }

        // Foreground check: phone app MUST be actively open
        if (!isForegroundActive()) {
            Log.w(TAG, "Rejecting watch request: Phone app is not in foreground");
            sendErrorResponse(
                context,
                sourceNodeId,
                getReturnPath(path),
                clientRequestId,
                "PHONE_APP_NOT_ACTIVE",
                "Open SANKALPA on your phone to record."
            );
            return;
        }

        SankalpaWatchBridgePlugin plugin = pluginRef.get();
        if (plugin == null) {
            Log.w(TAG, "Plugin reference is null despite foreground flag");
            sendErrorResponse(
                context,
                sourceNodeId,
                getReturnPath(path),
                clientRequestId,
                "PHONE_APP_NOT_ACTIVE",
                "Phone bridge is initializing, please retry."
            );
            return;
        }

        // Forward to Capacitor JavaScript bridge
        plugin.notifyIncomingWatchMessage(sourceNodeId, path, clientRequestId, rawJson);
    }

    public static String getReturnPath(String requestPath) {
        if (PATH_GET_CONFIGS.equals(requestPath)) {
            return PATH_CONFIGS_RESPONSE;
        }
        return PATH_ENTRY_RESPONSE;
    }

    public static void sendErrorResponse(
        Context context,
        String nodeId,
        String returnPath,
        String clientRequestId,
        String errorCode,
        String errorMessage
    ) {
        try {
            JSONObject root = new JSONObject();
            root.put("protocolVersion", SUPPORTED_PROTOCOL_VERSION);
            root.put("messagePath", returnPath);
            root.put("clientRequestId", clientRequestId);
            root.put("status", "error");

            JSONObject errorObj = new JSONObject();
            errorObj.put("code", errorCode);
            errorObj.put("message", errorMessage);
            root.put("error", errorObj);

            byte[] bytes = root.toString().getBytes(StandardCharsets.UTF_8);
            MessageClient client = Wearable.getMessageClient(context);
            client.sendMessage(nodeId, returnPath, bytes).addOnFailureListener(e -> {
                Log.e(TAG, "Failed to send error response to watch node " + nodeId, e);
            });
        } catch (Exception e) {
            Log.e(TAG, "Error constructing error response", e);
        }
    }
}
