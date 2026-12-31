package me.adidotzip.music

import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        val barStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        enableEdgeToEdge(barStyle, barStyle)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            keepInBackground()
        }
        super.onCreate(savedInstanceState)
    }

    /**
     * Leaving the app with the back button destroys it before Android 12 and only moves it to
     * the background since. The first callback is asked last, when no page is left to go back to.
     */
    private fun keepInBackground() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    moveTaskToBack(true)
                }
            },
        )
    }
}
