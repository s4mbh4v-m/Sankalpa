package com.sankalpa.personal.wearable;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.util.Log;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native SQLite persistence on the phone enabling WearableListenerService to receive,
 * deduplicate, and durably store watch-originated records and deliver cached watch configs
 * even when the Capacitor WebView / phone UI is closed or force-stopped.
 */
public class PhoneWatchSyncDatabase extends SQLiteOpenHelper {
    private static final String TAG = "PhoneWatchSyncDB";
    private static final String DB_NAME = "sankalpa_phone_sync.db";
    private static final int DB_VERSION = 1;

    public static final String STATUS_PENDING = "PENDING_LEDGER_INGEST";
    public static final String STATUS_COMMITTED = "COMMITTED_TO_LEDGER";
    public static final String STATUS_REJECTED = "REJECTED";

    private static volatile PhoneWatchSyncDatabase instance;

    public static PhoneWatchSyncDatabase getInstance(Context context) {
        if (instance == null) {
            synchronized (PhoneWatchSyncDatabase.class) {
                if (instance == null) {
                    instance = new PhoneWatchSyncDatabase(context.getApplicationContext());
                }
            }
        }
        return instance;
    }

    private PhoneWatchSyncDatabase(Context context) {
        super(context, DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        db.enableWriteAheadLogging();
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS phone_watch_inbox (" +
            "client_request_id TEXT PRIMARY KEY, " +
            "record_id TEXT NOT NULL, " +
            "message_path TEXT NOT NULL, " +
            "raw_json TEXT NOT NULL, " +
            "payload_json TEXT NOT NULL, " +
            "status TEXT NOT NULL, " +
            "points_awarded REAL, " +
            "resulting_balance REAL, " +
            "transaction_id TEXT, " +
            "breakdown TEXT, " +
            "error_code TEXT, " +
            "error_message TEXT, " +
            "created_at TEXT NOT NULL, " +
            "updated_at TEXT NOT NULL" +
            ")"
        );

        db.execSQL(
            "CREATE INDEX IF NOT EXISTS idx_phone_inbox_status_created " +
            "ON phone_watch_inbox(status, created_at)"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS phone_watch_config (" +
            "id INTEGER PRIMARY KEY, " +
            "config_json TEXT NOT NULL, " +
            "config_version TEXT NOT NULL, " +
            "updated_at TEXT NOT NULL" +
            ")"
        );

        db.execSQL(
            "CREATE TABLE IF NOT EXISTS phone_watch_deleted (" +
            "client_request_id TEXT PRIMARY KEY, " +
            "deleted_at TEXT NOT NULL" +
            ")"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // Future migrations preserved here
    }

    public static String nowIso() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    public static class ConfigSnapshot {
        public final String configJson;
        public final String configVersion;
        public final String updatedAt;

        public ConfigSnapshot(String configJson, String configVersion, String updatedAt) {
            this.configJson = configJson;
            this.configVersion = configVersion;
            this.updatedAt = updatedAt;
        }
    }

    public static class InboxEntry {
        public final String clientRequestId;
        public final String recordId;
        public final String messagePath;
        public final String rawJson;
        public final String payloadJson;
        public final String status;
        public final Double pointsAwarded;
        public final Double resultingBalance;
        public final String transactionId;
        public final String breakdown;
        public final String errorCode;
        public final String errorMessage;
        public final String createdAt;
        public final String updatedAt;

        public InboxEntry(
            String clientRequestId,
            String recordId,
            String messagePath,
            String rawJson,
            String payloadJson,
            String status,
            Double pointsAwarded,
            Double resultingBalance,
            String transactionId,
            String breakdown,
            String errorCode,
            String errorMessage,
            String createdAt,
            String updatedAt
        ) {
            this.clientRequestId = clientRequestId;
            this.recordId = recordId;
            this.messagePath = messagePath;
            this.rawJson = rawJson;
            this.payloadJson = payloadJson;
            this.status = status;
            this.pointsAwarded = pointsAwarded;
            this.resultingBalance = resultingBalance;
            this.transactionId = transactionId;
            this.breakdown = breakdown;
            this.errorCode = errorCode;
            this.errorMessage = errorMessage;
            this.createdAt = createdAt;
            this.updatedAt = updatedAt;
        }
    }

    public static class UpsertOutcome {
        public final boolean alreadyExisted;
        public final boolean deletedOnPhone;
        public final InboxEntry entry;

        public UpsertOutcome(boolean alreadyExisted, boolean deletedOnPhone, InboxEntry entry) {
            this.alreadyExisted = alreadyExisted;
            this.deletedOnPhone = deletedOnPhone;
            this.entry = entry;
        }
    }

    public synchronized void saveConfig(String configJson, String configVersion) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("id", 1);
        cv.put("config_json", configJson);
        cv.put("config_version", configVersion);
        cv.put("updated_at", nowIso());
        db.insertWithOnConflict("phone_watch_config", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    public synchronized ConfigSnapshot getCachedConfig() {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
            "SELECT config_json, config_version, updated_at FROM phone_watch_config WHERE id = 1",
            null
        )) {
            if (c.moveToFirst()) {
                return new ConfigSnapshot(
                    c.getString(0),
                    c.getString(1),
                    c.getString(2)
                );
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed reading cached config", e);
        }
        return null;
    }

    public synchronized UpsertOutcome upsertIncomingEntry(
        String clientRequestId,
        String recordId,
        String messagePath,
        String rawJson,
        String payloadJson
    ) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            if (isDeletedOnPhoneLocked(db, clientRequestId)) {
                db.setTransactionSuccessful();
                return new UpsertOutcome(true, true, null);
            }

            InboxEntry existing = getEntryLocked(db, clientRequestId);
            if (existing != null) {
                db.setTransactionSuccessful();
                return new UpsertOutcome(true, false, existing);
            }

            String now = nowIso();
            double estimatedPoints = computeBestEffortKarmaEstimateLocked(db, payloadJson);

            ContentValues cv = new ContentValues();
            cv.put("client_request_id", clientRequestId);
            cv.put("record_id", recordId);
            cv.put("message_path", messagePath);
            cv.put("raw_json", rawJson);
            cv.put("payload_json", payloadJson);
            cv.put("status", STATUS_PENDING);
            cv.put("points_awarded", estimatedPoints);
            cv.put("breakdown", "Saved on phone — syncing to Karma ledger");
            cv.put("created_at", now);
            cv.put("updated_at", now);

            db.insertOrThrow("phone_watch_inbox", null, cv);
            InboxEntry inserted = getEntryLocked(db, clientRequestId);
            db.setTransactionSuccessful();
            return new UpsertOutcome(false, false, inserted);
        } finally {
            db.endTransaction();
        }
    }

    public synchronized InboxEntry getEntry(String clientRequestId) {
        SQLiteDatabase db = getReadableDatabase();
        return getEntryLocked(db, clientRequestId);
    }

    public synchronized List<InboxEntry> getPendingEntries() {
        List<InboxEntry> list = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
            "SELECT client_request_id, record_id, message_path, raw_json, payload_json, status, " +
            "points_awarded, resulting_balance, transaction_id, breakdown, error_code, error_message, " +
            "created_at, updated_at " +
            "FROM phone_watch_inbox WHERE status = ? ORDER BY created_at ASC",
            new String[] { STATUS_PENDING }
        )) {
            while (c.moveToNext()) {
                list.add(readInboxCursor(c));
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed reading pending inbox entries", e);
        }
        return list;
    }

    public synchronized int getPendingCount() {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
            "SELECT COUNT(*) FROM phone_watch_inbox WHERE status = ?",
            new String[] { STATUS_PENDING }
        )) {
            if (c.moveToFirst()) {
                return c.getInt(0);
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed counting pending inbox entries", e);
        }
        return 0;
    }

    public synchronized void markEntryCommitted(
        String clientRequestId,
        String recordId,
        String transactionId,
        double pointsAwarded,
        double resultingBalance,
        String breakdown
    ) {
        SQLiteDatabase db = getWritableDatabase();
        String now = nowIso();
        ContentValues cv = new ContentValues();
        cv.put("status", STATUS_COMMITTED);
        if (recordId != null && !recordId.isEmpty()) {
            cv.put("record_id", recordId);
        }
        cv.put("transaction_id", transactionId);
        cv.put("points_awarded", pointsAwarded);
        cv.put("resulting_balance", resultingBalance);
        cv.put("breakdown", breakdown);
        cv.put("error_code", (String) null);
        cv.put("error_message", (String) null);
        cv.put("updated_at", now);

        int rows = db.update(
            "phone_watch_inbox",
            cv,
            "client_request_id = ?",
            new String[] { clientRequestId }
        );
        if (rows == 0) {
            cv.put("client_request_id", clientRequestId);
            cv.put("record_id", recordId != null ? recordId : clientRequestId);
            cv.put("message_path", "/sankalpa/create_entry");
            cv.put("raw_json", "{}");
            cv.put("payload_json", "{}");
            cv.put("created_at", now);
            db.insertWithOnConflict("phone_watch_inbox", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
        }
    }

    public synchronized void markEntryRejected(
        String clientRequestId,
        String errorCode,
        String errorMessage
    ) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("status", STATUS_REJECTED);
        cv.put("error_code", errorCode);
        cv.put("error_message", errorMessage);
        cv.put("updated_at", nowIso());
        db.update(
            "phone_watch_inbox",
            cv,
            "client_request_id = ?",
            new String[] { clientRequestId }
        );
    }

    public synchronized void recordDeletedClientRequestId(String clientRequestId) {
        if (clientRequestId == null || clientRequestId.isEmpty()) return;
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        cv.put("client_request_id", clientRequestId);
        cv.put("deleted_at", nowIso());
        db.insertWithOnConflict("phone_watch_deleted", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    public synchronized boolean isDeletedOnPhone(String clientRequestId) {
        SQLiteDatabase db = getReadableDatabase();
        return isDeletedOnPhoneLocked(db, clientRequestId);
    }

    public synchronized List<String> getDeletedClientRequestIds() {
        List<String> list = new ArrayList<>();
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery(
            "SELECT client_request_id FROM phone_watch_deleted ORDER BY deleted_at DESC LIMIT 200",
            null
        )) {
            while (c.moveToNext()) {
                list.add(c.getString(0));
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed reading deleted IDs", e);
        }
        return list;
    }

    private boolean isDeletedOnPhoneLocked(SQLiteDatabase db, String clientRequestId) {
        try (Cursor c = db.rawQuery(
            "SELECT 1 FROM phone_watch_deleted WHERE client_request_id = ? LIMIT 1",
            new String[] { clientRequestId }
        )) {
            return c.moveToFirst();
        }
    }

    private InboxEntry getEntryLocked(SQLiteDatabase db, String clientRequestId) {
        try (Cursor c = db.rawQuery(
            "SELECT client_request_id, record_id, message_path, raw_json, payload_json, status, " +
            "points_awarded, resulting_balance, transaction_id, breakdown, error_code, error_message, " +
            "created_at, updated_at " +
            "FROM phone_watch_inbox WHERE client_request_id = ? LIMIT 1",
            new String[] { clientRequestId }
        )) {
            if (c.moveToFirst()) {
                return readInboxCursor(c);
            }
        }
        return null;
    }

    private InboxEntry readInboxCursor(Cursor c) {
        return new InboxEntry(
            c.getString(0),
            c.getString(1),
            c.getString(2),
            c.getString(3),
            c.getString(4),
            c.getString(5),
            c.isNull(6) ? null : c.getDouble(6),
            c.isNull(7) ? null : c.getDouble(7),
            c.getString(8),
            c.getString(9),
            c.getString(10),
            c.getString(11),
            c.getString(12),
            c.getString(13)
        );
    }

    /**
     * Best-effort Karma preview from cached WatchConfig JSON when the phone WebView is closed.
     * Note: The phone TypeScript pointsEngine remains authoritative when draining into IndexedDB.
     */
    private double computeBestEffortKarmaEstimateLocked(SQLiteDatabase db, String payloadJson) {
        try {
            JSONObject payload = new JSONObject(payloadJson);
            String category = payload.optString("category", "");
            String typeId = payload.optString("typeId", "");

            String configJson = null;
            try (Cursor c = db.rawQuery("SELECT config_json FROM phone_watch_config WHERE id = 1", null)) {
                if (c.moveToFirst()) {
                    configJson = c.getString(0);
                }
            }
            if (configJson == null) return 0.0;

            JSONObject cfg = new JSONObject(configJson);
            if ("punya".equals(category)) {
                JSONArray arr = cfg.optJSONArray("punyaTypes");
                if (arr == null) return 0.0;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject t = arr.getJSONObject(i);
                    if (!typeId.equals(t.optString("id"))) continue;
                    String method = t.optString("calculationMethod", "duration");
                    if ("fixed".equals(method)) {
                        return t.optDouble("fixedPoints", 0.0);
                    } else if ("repetition".equals(method)) {
                        double reps = payload.optDouble("repetitions", 0.0);
                        double interval = Math.max(1.0, t.optDouble("repetitionIntervalCount", 1.0));
                        double pts = t.optDouble("pointsPerRepetitionInterval", 0.0);
                        return Math.round((reps / interval) * pts * 10.0) / 10.0;
                    } else {
                        double mins = payload.optDouble("durationMinutes", 0.0);
                        double interval = Math.max(1.0, t.optDouble("durationIntervalMinutes", 1.0));
                        double pts = t.optDouble("pointsPerDurationInterval", 0.0);
                        double mult = 1.0;
                        if (t.optBoolean("hasIntensityMultiplier", false) && payload.has("intensity")) {
                            JSONObject mults = cfg.optJSONObject("intensityMultipliers");
                            if (mults != null) {
                                mult = mults.optDouble(payload.optString("intensity", "moderate"), 1.0);
                            }
                        }
                        double base = Math.round((mins / interval) * pts * mult * 10.0) / 10.0;
                        JSONObject bonus = cfg.optJSONObject("bonusRules");
                        if (bonus != null) {
                            double thresh = bonus.optDouble("durationBonusThresholdMinutes", 0.0);
                            if (thresh > 0 && mins >= thresh) {
                                base += bonus.optDouble("durationBonusPoints", 0.0);
                            }
                        }
                        return Math.round(base * 10.0) / 10.0;
                    }
                }
            } else if ("papa".equals(category)) {
                JSONArray arr = cfg.optJSONArray("papaTypes");
                if (arr == null) return 0.0;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject t = arr.getJSONObject(i);
                    if (!typeId.equals(t.optString("id"))) continue;
                    String method = t.optString("chargingMethod", "per_unit");
                    double qty = payload.optDouble("quantity", 1.0);
                    double cost = 0.0;
                    if ("fixed_cost".equals(method)) {
                        cost = t.optDouble("fixedCost", 0.0);
                    } else if ("per_unit".equals(method)) {
                        cost = qty * t.optDouble("pointsPerUnit", 0.0);
                    } else if ("per_quantity".equals(method)) {
                        double interval = Math.max(1.0, t.optDouble("quantityInterval", 1.0));
                        cost = (qty / interval) * t.optDouble("pointsPerQuantityInterval", 0.0);
                    } else {
                        double interval = Math.max(1.0, t.optDouble("timeIntervalMinutes", 1.0));
                        cost = (qty / interval) * t.optDouble("pointsPerTimeInterval", 0.0);
                    }
                    return -(Math.round(cost * 100.0) / 100.0);
                }
            }
        } catch (Exception ignored) {}
        return 0.0;
    }
}
