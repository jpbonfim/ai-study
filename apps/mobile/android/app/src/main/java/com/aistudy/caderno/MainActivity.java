package com.aistudy.caderno;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The web layout draws behind the system bars and pads itself with the safe-area insets
        // (SystemBars insetsHandling "css" in capacitor.config.ts, web: platform/native/native.css).
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
    }
}
