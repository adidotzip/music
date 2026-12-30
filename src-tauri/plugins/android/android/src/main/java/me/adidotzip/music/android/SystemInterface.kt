package me.adidotzip.music.android

import android.content.res.Configuration
import android.media.AudioManager
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.addCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject

@InvokeArg
class WatchInsetsArgs {
    lateinit var channel: Channel
}

@InvokeArg
class SetBackHandlerArgs {
    /** Nothing gives the back button back to the system. */
    var channel: Channel? = null
}

/**
 * Fits the web view into the system: bars, cutouts, keyboard, back button and text size.
 *
 * Music can outlive the activity, and opening the app again creates another one with another
 * web view then.
 */
class SystemInterface {
    var activity: AppCompatActivity? = null
        private set
    private var webView: WebView? = null

    private var insetsChannel: Channel? = null
    private var insets = Insets.NONE

    private var backChannel: Channel? = null
    private var closeCallback: OnBackPressedCallback? = null
    private var historyCallback: OnBackPressedCallback? = null

    fun attach(webView: WebView) {
        val activity = webView.context as? AppCompatActivity
        if (activity == null || activity === this.activity) {
            return
        }

        this.activity = activity
        this.webView = webView
        closeCallback = null
        historyCallback = activity.onBackPressedDispatcher.addCallback(activity, false) {
            webView.goBack()
        }
        // The volume buttons change the music, also while nothing plays.
        activity.volumeControlStream = AudioManager.STREAM_MUSIC
        applyTextSize(activity.resources.configuration)
        watchWindow(activity)
    }

    fun detach(activity: AppCompatActivity) {
        if (activity === this.activity) {
            this.activity = null
            webView = null
        }
    }

    fun onHistoryChanged(webView: WebView) {
        attach(webView)
        historyCallback?.isEnabled = webView.canGoBack()
    }

    /**
     * The app draws behind the system bars. Not every version of the web view reports them as
     * safe areas, so the page gets their sizes from here.
     */
    private fun watchWindow(activity: AppCompatActivity) {
        val content = activity.findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val keyboard = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            // The page shrinks to what the keyboard leaves, so the focused field stays visible.
            view.setPadding(0, 0, 0, keyboard.bottom)
            insets = Insets.of(
                bars.left, bars.top, bars.right, if (keyboard.bottom > 0) 0 else bars.bottom,
            )
            sendInsets()

            WindowInsetsCompat.Builder(windowInsets)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build()
        }
        ViewCompat.requestApplyInsets(content)
    }

    fun watchInsets(invoke: Invoke) {
        insetsChannel = invoke.parseArgs(WatchInsetsArgs::class.java).channel
        invoke.resolve()
        sendInsets()
    }

    private fun sendInsets() {
        val density = activity?.resources?.displayMetrics?.density ?: return
        insetsChannel?.send(
            JSObject().apply {
                put("top", (insets.top / density).toDouble())
                put("right", (insets.right / density).toDouble())
                put("bottom", (insets.bottom / density).toDouble())
                put("left", (insets.left / density).toDouble())
            },
        )
    }

    /**
     * Only taken over while something is open that back should close. Otherwise it goes through
     * the pages, and the system can preview what is behind the app.
     */
    fun setBackHandler(invoke: Invoke) {
        backChannel = invoke.parseArgs(SetBackHandlerArgs::class.java).channel
        closeCallback?.remove()
        closeCallback = activity?.takeIf { backChannel != null }?.let { activity ->
            // The callback added last is asked first.
            activity.onBackPressedDispatcher.addCallback(activity) {
                backChannel?.send(JSObject())
            }
        }
        invoke.resolve()
    }

    /** The web view only looks at this when it is created. */
    fun applyTextSize(configuration: Configuration) {
        webView?.settings?.textZoom = (configuration.fontScale * 100).toInt()
    }
}
