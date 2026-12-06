package app.daynest.personal;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DaynestFilesPlugin.class);
        registerPlugin(DaynestRemindersPlugin.class);
        registerPlugin(DaynestGentlePlugin.class);
        registerPlugin(DaynestMapsPlugin.class);
        registerPlugin(DaynestBrowsersPlugin.class);
        registerPlugin(DaynestSpeechPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
