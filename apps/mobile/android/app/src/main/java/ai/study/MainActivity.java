package ai.study;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // The web layout draws behind the system bars and pads itself with the safe-area insets
        // (SystemBars insetsHandling "css" in capacitor.config.ts, web: platform/native/native.css).
        // Only after super.onCreate(): BridgeActivity switches to the no-action-bar theme there, and
        // creating the window earlier leaves a native action bar above the WebView.
        EdgeToEdge.enable(this);
    }
}
