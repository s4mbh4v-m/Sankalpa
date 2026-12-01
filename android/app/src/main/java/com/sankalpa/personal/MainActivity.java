package com.sankalpa.personal;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.sankalpa.personal.backup.SankalpaBackupPlugin;
import com.sankalpa.personal.wearable.SankalpaWatchBridgePlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SankalpaWatchBridgePlugin.class);
        registerPlugin(SankalpaBackupPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        SankalpaWatchBridgePlugin.setAppResumed(true);
    }

    @Override
    public void onPause() {
        super.onPause();
        SankalpaWatchBridgePlugin.setAppResumed(false);
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        SankalpaWatchBridgePlugin.setAppResumed(false);
    }
}
