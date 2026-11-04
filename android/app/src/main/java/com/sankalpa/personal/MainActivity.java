package com.sankalpa.personal;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.sankalpa.personal.wearable.SankalpaWatchBridgePlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SankalpaWatchBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        SankalpaWatchBridgePlugin.setAppResumed(true);
    }

    @Override
    protected void onPause() {
        super.onPause();
        SankalpaWatchBridgePlugin.setAppResumed(false);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        SankalpaWatchBridgePlugin.setAppResumed(false);
    }
}
