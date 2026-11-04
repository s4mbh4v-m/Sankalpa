package com.sankalpa.personal.watchbridge;

import android.util.Log;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.WearableListenerService;

public class SankalpaWearableListenerService extends WearableListenerService {
    private static final String TAG = "SankalpaWearListener";

    @Override
    public void onMessageReceived(MessageEvent messageEvent) {
        String path = messageEvent.getPath();
        Log.d(TAG, "Wearable message received on path: " + path);

        if (path != null && path.startsWith("/sankalpa")) {
            SankalpaWatchBridge.handleIncomingMessage(this, messageEvent);
        } else {
            super.onMessageReceived(messageEvent);
        }
    }
}
