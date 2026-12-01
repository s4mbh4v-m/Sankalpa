package com.sankalpa.personal.backup;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

@CapacitorPlugin(name = "SankalpaBackup")
public class SankalpaBackupPlugin extends Plugin {
    private static final String TAG = "SankalpaBackupPlugin";
    private static final String PREFS_NAME = "sankalpa_backup_prefs";
    private static final String KEY_TREE_URI = "tree_uri";
    private static final String KEY_FOLDER_NAME = "folder_name";
    private static final String KEY_PROVIDER_LABEL = "provider_label";

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void getBackupLocation(PluginCall call) {
        SharedPreferences prefs = getPrefs();
        String uriStr = prefs.getString(KEY_TREE_URI, null);

        if (uriStr == null || uriStr.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("hasLocation", false);
            ret.put("isAccessible", false);
            call.resolve(ret);
            return;
        }

        Uri treeUri = Uri.parse(uriStr);
        ContentResolver resolver = getContext().getContentResolver();
        String savedFolderName = prefs.getString(KEY_FOLDER_NAME, "Selected Folder");
        String savedProviderLabel = prefs.getString(KEY_PROVIDER_LABEL, "Device Storage");

        LocationCheckResult check = checkLocationStatus(resolver, treeUri);
        String folderName = check.folderName != null && !check.folderName.isEmpty()
            ? check.folderName
            : savedFolderName;
        String providerLabel = savedProviderLabel != null && !savedProviderLabel.isEmpty()
            ? savedProviderLabel
            : resolveProviderLabel(treeUri);

        if (check.isAccessible && !folderName.equals(savedFolderName)) {
            prefs.edit().putString(KEY_FOLDER_NAME, folderName).apply();
        }

        JSObject ret = new JSObject();
        ret.put("hasLocation", true);
        ret.put("isAccessible", check.isAccessible);
        ret.put("folderName", folderName);
        ret.put("providerLabel", providerLabel);
        ret.put("displayLabel", buildDisplayLabel(folderName, providerLabel));
        ret.put("treeUri", uriStr);
        if (check.invalidReason != null) {
            ret.put("invalidReason", check.invalidReason);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void chooseBackupLocation(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION |
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            );
            startActivityForResult(call, intent, "handleChooseLocationResult");
        } catch (Exception e) {
            Log.e(TAG, "Failed to launch folder picker", e);
            call.reject("Unable to open folder picker: " + e.getMessage(), "PICKER_LAUNCH_FAILED");
        }
    }

    @ActivityCallback
    private void handleChooseLocationResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }

        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            ret.put("hasLocation", false);
            ret.put("isAccessible", false);
            call.resolve(ret);
            return;
        }

        Intent data = result.getData();
        Uri treeUri = data.getData();
        ContentResolver resolver = getContext().getContentResolver();

        try {
            int takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            resolver.takePersistableUriPermission(treeUri, takeFlags);
        } catch (SecurityException se) {
            Log.e(TAG, "Failed to persist URI permission", se);
            call.reject(
                "Permission could not be persisted for the selected folder. Please choose a different storage folder.",
                "PERMISSION_PERSIST_FAILED"
            );
            return;
        } catch (Exception e) {
            Log.e(TAG, "Unexpected error taking persistable URI permission", e);
            call.reject("Failed to access the selected folder: " + e.getMessage(), "PERMISSION_PERSIST_FAILED");
            return;
        }

        LocationCheckResult check = checkLocationStatus(resolver, treeUri);
        if (!check.isAccessible) {
            call.reject(
                "The selected folder does not allow creating backup files. Please choose a writable folder.",
                check.invalidReason != null ? check.invalidReason : "FOLDER_NOT_WRITABLE"
            );
            return;
        }

        String folderName = check.folderName != null && !check.folderName.isEmpty()
            ? check.folderName
            : resolveFallbackFolderName(treeUri);
        String providerLabel = resolveProviderLabel(treeUri);

        SharedPreferences prefs = getPrefs();
        String previousUriStr = prefs.getString(KEY_TREE_URI, null);
        if (previousUriStr != null && !previousUriStr.isEmpty() && !previousUriStr.equals(treeUri.toString())) {
            try {
                resolver.releasePersistableUriPermission(
                    Uri.parse(previousUriStr),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                );
            } catch (Exception ignored) {
                // Previous URI permission may already have been revoked
            }
        }

        prefs
            .edit()
            .putString(KEY_TREE_URI, treeUri.toString())
            .putString(KEY_FOLDER_NAME, folderName)
            .putString(KEY_PROVIDER_LABEL, providerLabel)
            .apply();

        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("hasLocation", true);
        ret.put("isAccessible", true);
        ret.put("folderName", folderName);
        ret.put("providerLabel", providerLabel);
        ret.put("displayLabel", buildDisplayLabel(folderName, providerLabel));
        ret.put("treeUri", treeUri.toString());
        call.resolve(ret);
    }

    @PluginMethod
    public void writeBackupFile(PluginCall call) {
        String fileName = call.getString("fileName");
        String content = call.getString("content");

        if (fileName == null || fileName.trim().isEmpty() || content == null || content.isEmpty()) {
            call.reject("Backup filename and non-empty JSON content are required.", "INVALID_INPUT");
            return;
        }

        SharedPreferences prefs = getPrefs();
        String uriStr = prefs.getString(KEY_TREE_URI, null);
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("No backup folder is selected.", "NO_LOCATION_SELECTED");
            return;
        }

        Uri treeUri = Uri.parse(uriStr);
        ContentResolver resolver = getContext().getContentResolver();

        LocationCheckResult check = checkLocationStatus(resolver, treeUri);
        if (!check.isAccessible) {
            String message = "PERMISSION_REVOKED".equals(check.invalidReason)
                ? "Access permission to the backup folder was revoked. Please select the backup folder again."
                : "The selected backup folder is missing or no longer writable. Please choose a new backup location.";
            call.reject(message, check.invalidReason != null ? check.invalidReason : "FOLDER_MISSING");
            return;
        }

        String folderName = check.folderName != null && !check.folderName.isEmpty()
            ? check.folderName
            : prefs.getString(KEY_FOLDER_NAME, "Selected Folder");
        String providerLabel = prefs.getString(KEY_PROVIDER_LABEL, resolveProviderLabel(treeUri));

        Uri parentDocUri;
        Uri createdDocUri = null;
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);

        try {
            parentDocUri = DocumentsContract.buildDocumentUriUsingTree(
                treeUri,
                DocumentsContract.getTreeDocumentId(treeUri)
            );
            createdDocUri = DocumentsContract.createDocument(
                resolver,
                parentDocUri,
                "application/json",
                fileName.trim()
            );
        } catch (SecurityException se) {
            Log.e(TAG, "SecurityException creating document", se);
            call.reject(
                "Permission to create files in this folder was denied. Please select the backup folder again.",
                "PERMISSION_REVOKED"
            );
            return;
        } catch (Exception e) {
            Log.e(TAG, "Failed to create document in SAF folder", e);
            call.reject("Could not create backup file: " + e.getMessage(), "CREATE_FAILED");
            return;
        }

        if (createdDocUri == null) {
            call.reject("Android could not create the backup file in the chosen folder.", "CREATE_FAILED");
            return;
        }

        try {
            OutputStream openedStream;
            try {
                openedStream = resolver.openOutputStream(createdDocUri, "wt");
            } catch (IllegalArgumentException | UnsupportedOperationException modeEx) {
                openedStream = resolver.openOutputStream(createdDocUri, "w");
            }
            try (OutputStream os = openedStream) {
                if (os == null) {
                    throw new IOException("Unable to open output stream for backup file.");
                }
                os.write(bytes);
                os.flush();
            }

            VerifiedFileInfo verified = verifyWrittenDocument(resolver, createdDocUri, bytes.length);
            if (!verified.exists || verified.sizeBytes <= 0 || verified.sizeBytes != bytes.length) {
                safeDeleteDocument(resolver, createdDocUri);
                call.reject(
                    "Backup file write verification failed (written file was empty or incomplete).",
                    "VERIFICATION_FAILED"
                );
                return;
            }

            String finalFileName = verified.displayName != null && !verified.displayName.isEmpty()
                ? verified.displayName
                : fileName.trim();

            JSObject res = new JSObject();
            res.put("success", true);
            res.put("fileName", finalFileName);
            res.put("fileUri", createdDocUri.toString());
            res.put("folderName", folderName);
            res.put("providerLabel", providerLabel);
            res.put("displayLabel", buildDisplayLabel(folderName, providerLabel));
            res.put("byteSize", verified.sizeBytes);
            call.resolve(res);
        } catch (IOException ioe) {
            Log.e(TAG, "IOException writing SAF backup file", ioe);
            safeDeleteDocument(resolver, createdDocUri);
            String msg = ioe.getMessage() != null ? ioe.getMessage() : "I/O error writing backup file.";
            String code = msg.toLowerCase().contains("enospc") || msg.toLowerCase().contains("space")
                ? "INSUFFICIENT_STORAGE"
                : "WRITE_FAILED";
            call.reject("Failed to write backup file: " + msg, code);
        } catch (SecurityException se) {
            Log.e(TAG, "SecurityException writing SAF backup file", se);
            safeDeleteDocument(resolver, createdDocUri);
            call.reject("Write permission was denied for the backup folder.", "PERMISSION_REVOKED");
        } catch (Exception e) {
            Log.e(TAG, "Unexpected exception writing SAF backup file", e);
            safeDeleteDocument(resolver, createdDocUri);
            call.reject("Failed to export backup: " + e.getMessage(), "WRITE_FAILED");
        }
    }

    @PluginMethod
    public void openOrShareBackupFile(PluginCall call) {
        String fileUriStr = call.getString("fileUri");
        String mode = call.getString("mode", "share");

        if (fileUriStr == null || fileUriStr.trim().isEmpty()) {
            call.reject("Backup file URI is required.", "INVALID_INPUT");
            return;
        }

        Uri fileUri = Uri.parse(fileUriStr);

        try {
            Intent targetIntent;
            String chooserTitle;
            if ("open".equalsIgnoreCase(mode)) {
                targetIntent = new Intent(Intent.ACTION_VIEW);
                targetIntent.setDataAndType(fileUri, "application/json");
                targetIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooserTitle = "Open SANKALPA Backup";
            } else {
                targetIntent = new Intent(Intent.ACTION_SEND);
                targetIntent.setType("application/json");
                targetIntent.putExtra(Intent.EXTRA_STREAM, fileUri);
                targetIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooserTitle = "Share SANKALPA Backup";
            }

            Activity activity = getActivity();
            if (activity == null) {
                call.reject("App activity is unavailable to open or share the backup file.", "ACTIVITY_UNAVAILABLE");
                return;
            }

            targetIntent.setClipData(android.content.ClipData.newRawUri("Sankalpa Backup", fileUri));
            Intent chooser = Intent.createChooser(targetIntent, chooserTitle);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(chooser);

            JSObject res = new JSObject();
            res.put("success", true);
            call.resolve(res);
        } catch (ActivityNotFoundException anfe) {
            call.reject("No application is installed to handle JSON backup files.", "NO_HANDLER_APP");
        } catch (Exception e) {
            Log.e(TAG, "Failed to open/share backup file", e);
            call.reject("Could not open or share backup file: " + e.getMessage(), "SHARE_FAILED");
        }
    }

    private static class LocationCheckResult {
        boolean isAccessible;
        String folderName;
        String invalidReason;
    }

    private LocationCheckResult checkLocationStatus(ContentResolver resolver, Uri treeUri) {
        LocationCheckResult res = new LocationCheckResult();
        if (!hasPersistedReadWritePermission(resolver, treeUri)) {
            res.isAccessible = false;
            res.invalidReason = "PERMISSION_REVOKED";
            return res;
        }

        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            String[] projection = new String[] {
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_FLAGS
            };

            try (Cursor cursor = resolver.query(docUri, projection, null, null, null)) {
                if (cursor == null || !cursor.moveToFirst()) {
                    res.isAccessible = false;
                    res.invalidReason = "FOLDER_MISSING";
                    return res;
                }

                int nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
                int mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE);
                int flagsIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS);

                String displayName = nameIdx >= 0 ? cursor.getString(nameIdx) : null;
                String mimeType = mimeIdx >= 0 ? cursor.getString(mimeIdx) : null;
                int flags = flagsIdx >= 0 ? cursor.getInt(flagsIdx) : 0;

                boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mimeType);
                boolean canCreate = (flags & DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE) != 0;

                if (!isDir || !canCreate) {
                    res.isAccessible = false;
                    res.invalidReason = "FOLDER_NOT_WRITABLE";
                    return res;
                }

                res.isAccessible = true;
                res.folderName = displayName != null && !displayName.isEmpty()
                    ? displayName
                    : resolveFallbackFolderName(treeUri);
                return res;
            }
        } catch (SecurityException se) {
            res.isAccessible = false;
            res.invalidReason = "PERMISSION_REVOKED";
            return res;
        } catch (Exception e) {
            Log.w(TAG, "Folder verification failed for " + treeUri, e);
            res.isAccessible = false;
            res.invalidReason = "FOLDER_MISSING";
            return res;
        }
    }

    private boolean hasPersistedReadWritePermission(ContentResolver resolver, Uri targetUri) {
        List<UriPermission> perms = resolver.getPersistedUriPermissions();
        for (UriPermission perm : perms) {
            if (perm.getUri().equals(targetUri) && perm.isReadPermission() && perm.isWritePermission()) {
                return true;
            }
        }
        return false;
    }

    private static class VerifiedFileInfo {
        boolean exists;
        long sizeBytes;
        String displayName;
    }

    private VerifiedFileInfo verifyWrittenDocument(ContentResolver resolver, Uri docUri, long expectedBytes) {
        VerifiedFileInfo info = new VerifiedFileInfo();
        String[] projection = new String[] {
            OpenableColumns.DISPLAY_NAME,
            OpenableColumns.SIZE
        };

        try (Cursor cursor = resolver.query(docUri, projection, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                info.exists = true;
                int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (nameIdx >= 0) {
                    info.displayName = cursor.getString(nameIdx);
                }
                if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                    info.sizeBytes = cursor.getLong(sizeIdx);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed querying verified file metadata", e);
        }

        // Stream verification when provider does not report OpenableColumns.SIZE or reports stale size
        if (info.sizeBytes <= 0 || info.sizeBytes != expectedBytes) {
            try (InputStream is = resolver.openInputStream(docUri)) {
                if (is != null) {
                    info.exists = true;
                    byte[] buf = new byte[4096];
                    long total = 0;
                    int read;
                    while ((read = is.read(buf)) != -1) {
                        total += read;
                    }
                    info.sizeBytes = total;
                }
            } catch (Exception e) {
                Log.w(TAG, "Stream verification failed", e);
            }
        }

        return info;
    }

    private void safeDeleteDocument(ContentResolver resolver, Uri docUri) {
        if (docUri == null) return;
        try {
            DocumentsContract.deleteDocument(resolver, docUri);
        } catch (Exception ignored) {
            // Best-effort cleanup of failed/empty document
        }
    }

    private String resolveFallbackFolderName(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            if (docId != null && !docId.isEmpty()) {
                int colonIdx = docId.indexOf(':');
                String rel = colonIdx >= 0 ? docId.substring(colonIdx + 1) : docId;
                if (rel.isEmpty()) {
                    return "Storage Root";
                }
                int slashIdx = rel.lastIndexOf('/');
                return slashIdx >= 0 && slashIdx + 1 < rel.length()
                    ? rel.substring(slashIdx + 1)
                    : rel;
            }
        } catch (Exception ignored) {}
        return "Selected Folder";
    }

    private String resolveProviderLabel(Uri treeUri) {
        String authority = treeUri.getAuthority();
        if (authority == null) {
            return "Document Storage";
        }
        if ("com.android.externalstorage.documents".equals(authority)) {
            try {
                String docId = DocumentsContract.getTreeDocumentId(treeUri);
                if (docId != null && docId.startsWith("primary:")) {
                    return "Internal Storage";
                }
                return "External Storage";
            } catch (Exception ignored) {
                return "Device Storage";
            }
        }
        if ("com.android.providers.downloads.documents".equals(authority)) {
            return "Downloads Provider";
        }
        if (authority.contains("google") || authority.contains("drive")) {
            return "Google Drive";
        }
        return "Document Provider";
    }

    private String buildDisplayLabel(String folderName, String providerLabel) {
        if (providerLabel != null && !providerLabel.isEmpty()) {
            return folderName + " (" + providerLabel + ")";
        }
        return folderName;
    }
}
