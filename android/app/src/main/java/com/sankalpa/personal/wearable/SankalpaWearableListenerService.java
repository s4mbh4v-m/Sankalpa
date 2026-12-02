package com.sankalpa.personal.wearable;

import android.util.Log;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.Wearable;
import com.google.android.gms.wearable.WearableListenerService;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Background WearableListenerService on the phone.
 * Receives Watch messages even when the phone app UI is closed or force-stopped,
 * persists incoming entries durably & idempotently into PhoneWatchSyncDatabase,
 * and delivers cached configurations without launching MainActivity or background JS.
 */
public class SankalpaWearableListenerService extends WearableListenerService {
    private static final String TAG = "SankalpaWearListener";
    private static final int SUPPORTED_PROTOCOL_VERSION = 1;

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

        switch (path) {
            case "/sankalpa/ping":
                handlePing(senderNodeId, jsonString);
                break;

            case "/sankalpa/get_configs":
                handleGetConfigs(senderNodeId, jsonString);
                break;

            case "/sankalpa/create_entry":
                handleCreateEntry(senderNodeId, jsonString);
                break;

            case "/sankalpa/reconcile_status":
                handleReconcileStatus(senderNodeId, jsonString);
                break;

            default:
                if (SankalpaWatchBridgePlugin.isForegroundActive()) {
                    SankalpaWatchBridgePlugin.handleIncomingWatchMessage(senderNodeId, path, jsonString);
                } else {
                    sendErrorResponse(
                        senderNodeId,
                        getResponsePath(path),
                        extractRequestId(jsonString),
                        "MALFORMED_REQUEST",
                        "Unknown message path: " + path
                    );
                }
                break;
        }
    }

    private void handlePing(String nodeId, String requestJson) {
        String requestId = extractRequestId(requestJson);
        boolean foreground = SankalpaWatchBridgePlugin.isForegroundActive();
        PhoneWatchSyncDatabase db = PhoneWatchSyncDatabase.getInstance(this);

        if (foreground && SankalpaWatchBridgePlugin.handleIncomingWatchMessage(nodeId, "/sankalpa/ping", requestJson)) {
            return;
        }

        try {
            JSONObject payload = new JSONObject();
            payload.put("pong", true);
            payload.put("backgroundReady", true);
            payload.put("appForeground", foreground);
            payload.put("pendingInboxCount", db.getPendingCount());
            payload.put("timestamp", PhoneWatchSyncDatabase.nowIso());

            sendSuccessResponse(nodeId, "/sankalpa/ping_response", requestId, payload);
        } catch (Exception e) {
            Log.e(TAG, "Failed sending background ping response", e);
        }
    }

    private void handleGetConfigs(String nodeId, String requestJson) {
        String requestId = extractRequestId(requestJson);

        // If phone WebView is actively open, serve freshest live settings directly
        if (SankalpaWatchBridgePlugin.isForegroundActive()) {
            boolean forwarded = SankalpaWatchBridgePlugin.handleIncomingWatchMessage(
                nodeId,
                "/sankalpa/get_configs",
                requestJson
            );
            if (forwarded) {
                return;
            }
        }

        // Background/closed path: serve cached WatchConfig snapshot from native SQLite
        PhoneWatchSyncDatabase db = PhoneWatchSyncDatabase.getInstance(this);
        PhoneWatchSyncDatabase.ConfigSnapshot snapshot = db.getCachedConfig();
        if (snapshot == null) {
            sendErrorResponse(
                nodeId,
                "/sankalpa/configs_response",
                requestId,
                "CONFIG_NOT_INITIALIZED",
                "Open SANKALPA on phone once to sync activity rules."
            );
            return;
        }

        try {
            JSONObject payload = new JSONObject(snapshot.configJson);
            sendSuccessResponse(nodeId, "/sankalpa/configs_response", requestId, payload);
        } catch (Exception e) {
            Log.e(TAG, "Failed parsing cached config JSON", e);
            sendErrorResponse(
                nodeId,
                "/sankalpa/configs_response",
                requestId,
                "DB_ERROR",
                "Cached phone configuration was unreadable."
            );
        }
    }

    private void handleCreateEntry(String nodeId, String requestJson) {
        JSONObject reqObj;
        try {
            reqObj = new JSONObject(requestJson);
        } catch (Exception e) {
            sendErrorResponse(nodeId, "/sankalpa/entry_response", "", "MALFORMED_REQUEST", "Invalid JSON payload.");
            return;
        }

        String clientRequestId = reqObj.optString("clientRequestId", "");
        int protocolVersion = reqObj.optInt("protocolVersion", 1);
        JSONObject payloadObj = reqObj.optJSONObject("payload");

        if (protocolVersion != SUPPORTED_PROTOCOL_VERSION) {
            sendErrorResponse(
                nodeId,
                "/sankalpa/entry_response",
                clientRequestId,
                "UNSUPPORTED_PROTOCOL",
                "Unsupported protocol version: " + protocolVersion
            );
            return;
        }

        if (clientRequestId.isEmpty() || payloadObj == null) {
            sendErrorResponse(
                nodeId,
                "/sankalpa/entry_response",
                clientRequestId,
                "MALFORMED_REQUEST",
                "clientRequestId and payload are required."
            );
            return;
        }

        String category = payloadObj.optString("category", "");
        String typeId = payloadObj.optString("typeId", "");
        if ((!"punya".equals(category) && !"papa".equals(category)) || typeId.isEmpty()) {
            sendErrorResponse(
                nodeId,
                "/sankalpa/entry_response",
                clientRequestId,
                "MALFORMED_REQUEST",
                "Valid category and typeId are required."
            );
            return;
        }

        String recordId = payloadObj.optString("recordId", "");
        if (recordId.isEmpty()) {
            recordId = ("punya".equals(category) ? "act_" : "cns_") + UUID.randomUUID().toString();
            try {
                payloadObj.put("recordId", recordId);
                reqObj.put("payload", payloadObj);
            } catch (Exception ignored) {}
        }

        String normalizedRawJson = reqObj.toString();
        PhoneWatchSyncDatabase db = PhoneWatchSyncDatabase.getInstance(this);
        PhoneWatchSyncDatabase.UpsertOutcome outcome = db.upsertIncomingEntry(
            clientRequestId,
            recordId,
            "/sankalpa/create_entry",
            normalizedRawJson,
            payloadObj.toString()
        );

        // Deleted previously on phone: acknowledge without recreating
        if (outcome.deletedOnPhone) {
            try {
                JSONObject respPayload = new JSONObject();
                respPayload.put("recordId", recordId);
                respPayload.put("transactionId", "");
                respPayload.put("pointsAwarded", 0.0);
                respPayload.put("resultingBalance", 0.0);
                respPayload.put("breakdown", "Entry was deleted on phone");
                respPayload.put("isDuplicate", true);
                respPayload.put("persistedOnPhone", true);
                respPayload.put("deletedOnPhone", true);
                respPayload.put("syncStage", "PHONE_LEDGER_COMMITTED");
                sendSuccessResponse(nodeId, "/sankalpa/entry_response", clientRequestId, respPayload);
            } catch (Exception e) {
                Log.e(TAG, "Failed sending deleted ack", e);
            }
            return;
        }

        PhoneWatchSyncDatabase.InboxEntry entry = outcome.entry;

        // Already committed to IndexedDB earlier -> return exact cached authoritative receipt
        if (entry != null && PhoneWatchSyncDatabase.STATUS_COMMITTED.equals(entry.status)) {
            try {
                JSONObject respPayload = new JSONObject();
                respPayload.put("recordId", entry.recordId);
                respPayload.put("transactionId", entry.transactionId != null ? entry.transactionId : "");
                respPayload.put("pointsAwarded", entry.pointsAwarded != null ? entry.pointsAwarded : 0.0);
                if (entry.resultingBalance != null) {
                    respPayload.put("resultingBalance", entry.resultingBalance);
                }
                respPayload.put("breakdown", entry.breakdown != null ? entry.breakdown : "");
                respPayload.put("isDuplicate", true);
                respPayload.put("persistedOnPhone", true);
                respPayload.put("syncStage", "PHONE_LEDGER_COMMITTED");
                sendSuccessResponse(nodeId, "/sankalpa/entry_response", clientRequestId, respPayload);
            } catch (Exception e) {
                Log.e(TAG, "Failed sending committed duplicate ack", e);
            }
            return;
        }

        // Previously rejected permanently -> return cached error
        if (entry != null && PhoneWatchSyncDatabase.STATUS_REJECTED.equals(entry.status)) {
            sendErrorResponse(
                nodeId,
                "/sankalpa/entry_response",
                clientRequestId,
                entry.errorCode != null ? entry.errorCode : "VALIDATION_FAILED",
                entry.errorMessage != null ? entry.errorMessage : "Rejected by phone ledger rules."
            );
            return;
        }

        // Entry is persisted in phone native inbox (PENDING_LEDGER_INGEST).
        // If phone WebView is actively open right now, forward immediately for instant IndexedDB commit!
        if (SankalpaWatchBridgePlugin.isForegroundActive()) {
            boolean forwarded = SankalpaWatchBridgePlugin.handleIncomingWatchMessage(
                nodeId,
                "/sankalpa/create_entry",
                normalizedRawJson
            );
            if (forwarded) {
                return;
            }
        }

        // Phone app UI is closed / backgrounded / force-stopped:
        // Entry is already durably saved in PhoneWatchSyncDatabase! Confirm persistence back to watch.
        try {
            JSONObject respPayload = new JSONObject();
            respPayload.put("recordId", entry != null ? entry.recordId : recordId);
            respPayload.put("transactionId", "");
            respPayload.put("pointsAwarded", entry != null && entry.pointsAwarded != null ? entry.pointsAwarded : 0.0);
            respPayload.put("breakdown", entry != null && entry.breakdown != null
                ? entry.breakdown
                : "Saved on phone — syncing to Karma ledger");
            respPayload.put("isDuplicate", outcome.alreadyExisted);
            respPayload.put("persistedOnPhone", true);
            respPayload.put("syncStage", "PHONE_INBOX_STORED");

            sendSuccessResponse(nodeId, "/sankalpa/entry_response", clientRequestId, respPayload);
            Log.i(TAG, "Persisted watch entry offline-to-phone inbox: " + clientRequestId);
        } catch (Exception e) {
            Log.e(TAG, "Failed sending inbox persistence ack", e);
        }
    }

    private void handleReconcileStatus(String nodeId, String requestJson) {
        String requestId = extractRequestId(requestJson);
        try {
            JSONObject reqObj = new JSONObject(requestJson);
            JSONObject payload = reqObj.optJSONObject("payload");
            JSONArray ids = payload != null ? payload.optJSONArray("clientRequestIds") : null;

            PhoneWatchSyncDatabase db = PhoneWatchSyncDatabase.getInstance(this);
            JSONArray statuses = new JSONArray();

            if (ids != null) {
                for (int i = 0; i < ids.length(); i++) {
                    String cid = ids.optString(i, "");
                    if (cid.isEmpty()) continue;

                    JSONObject item = new JSONObject();
                    item.put("clientRequestId", cid);

                    if (db.isDeletedOnPhone(cid)) {
                        item.put("state", "DELETED");
                        statuses.put(item);
                        continue;
                    }

                    PhoneWatchSyncDatabase.InboxEntry entry = db.getEntry(cid);
                    if (entry == null) {
                        item.put("state", "UNKNOWN");
                    } else if (PhoneWatchSyncDatabase.STATUS_COMMITTED.equals(entry.status)) {
                        item.put("state", "COMMITTED");
                        item.put("recordId", entry.recordId);
                        item.put("transactionId", entry.transactionId != null ? entry.transactionId : "");
                        item.put("pointsAwarded", entry.pointsAwarded != null ? entry.pointsAwarded : 0.0);
                        if (entry.resultingBalance != null) {
                            item.put("resultingBalance", entry.resultingBalance);
                        }
                        item.put("breakdown", entry.breakdown != null ? entry.breakdown : "");
                        item.put("updatedAt", entry.updatedAt);
                    } else if (PhoneWatchSyncDatabase.STATUS_REJECTED.equals(entry.status)) {
                        item.put("state", "REJECTED");
                        item.put("errorCode", entry.errorCode != null ? entry.errorCode : "VALIDATION_FAILED");
                        item.put("errorMessage", entry.errorMessage != null ? entry.errorMessage : "Rejected");
                    } else {
                        item.put("state", "INBOX_PENDING");
                    }
                    statuses.put(item);
                }
            }

            JSONObject respPayload = new JSONObject();
            respPayload.put("statuses", statuses);
            sendSuccessResponse(nodeId, "/sankalpa/reconcile_status_response", requestId, respPayload);
        } catch (Exception e) {
            Log.e(TAG, "Failed handling reconcile_status", e);
            sendErrorResponse(nodeId, "/sankalpa/reconcile_status_response", requestId, "DB_ERROR", e.getMessage());
        }
    }

    private String extractRequestId(String jsonStr) {
        try {
            return new JSONObject(jsonStr).optString("clientRequestId", "");
        } catch (Exception ignored) {
            return "";
        }
    }

    private void sendSuccessResponse(String nodeId, String responsePath, String clientRequestId, JSONObject payload) {
        try {
            JSONObject response = new JSONObject();
            response.put("protocolVersion", SUPPORTED_PROTOCOL_VERSION);
            response.put("messagePath", responsePath);
            response.put("clientRequestId", clientRequestId);
            response.put("status", "success");
            response.put("payload", payload);

            byte[] bytes = response.toString().getBytes(StandardCharsets.UTF_8);
            Wearable.getMessageClient(this).sendMessage(nodeId, responsePath, bytes);
        } catch (Exception e) {
            Log.e(TAG, "Failed sending success response on " + responsePath, e);
        }
    }

    private void sendErrorResponse(String nodeId, String responsePath, String clientRequestId, String code, String message) {
        try {
            JSONObject response = new JSONObject();
            response.put("protocolVersion", SUPPORTED_PROTOCOL_VERSION);
            response.put("messagePath", responsePath);
            response.put("clientRequestId", clientRequestId);
            response.put("status", "error");

            JSONObject error = new JSONObject();
            error.put("code", code);
            error.put("message", message);
            response.put("error", error);

            byte[] bytes = response.toString().getBytes(StandardCharsets.UTF_8);
            Wearable.getMessageClient(this).sendMessage(nodeId, responsePath, bytes);
        } catch (Exception e) {
            Log.e(TAG, "Failed sending error response on " + responsePath, e);
        }
    }

    private String getResponsePath(String requestPath) {
        if ("/sankalpa/create_entry".equals(requestPath)) {
            return "/sankalpa/entry_response";
        } else if ("/sankalpa/get_configs".equals(requestPath)) {
            return "/sankalpa/configs_response";
        } else if ("/sankalpa/ping".equals(requestPath)) {
            return "/sankalpa/ping_response";
        } else if ("/sankalpa/reconcile_status".equals(requestPath)) {
            return "/sankalpa/reconcile_status_response";
        }
        return requestPath + "_response";
    }
}
