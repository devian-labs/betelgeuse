package dev.devianlabs.betelgeuse.mobile

import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Dark icons on transparent bars, for the app's default light theme, whatever the phone's dark mode
    // (the default style would follow the phone, and put white icons on the light page). Once the page
    // loads, it keeps them in step with its own theme (src/system_bars.rs).
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
  }
}
