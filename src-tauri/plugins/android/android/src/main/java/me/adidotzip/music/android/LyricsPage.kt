package me.adidotzip.music.android

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.graphics.Color
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject

@InvokeArg
class RunInLyricsPageArgs {
    lateinit var url: String
    lateinit var script: String
}

@InvokeArg
class ShowLyricsPageArgs {
    var visible: Boolean = false
}

/**
 * The page of the website that runs the Spicy Lyrics SDK, see `spicy_lyrics_page.rs`. Its web view
 * was not created by Tauri, so nothing of the app can be called from there. It lies outside of the
 * screen until the check for bots needs a click, and is shown in a dialog then.
 */
class LyricsPage(private val getActivity: () -> Activity?) {
    private var webView: WebView? = null
    private var dialog: Dialog? = null

    /** A web view that is closed drops its scripts without an answer. */
    private val running = mutableSetOf<Invoke>()

    /** The listener closed the check and is not asked again until the next start. */
    private var isDismissed = false

    fun run(invoke: Invoke) {
        val args = invoke.parseArgs(RunInLyricsPageArgs::class.java)
        val page = webView ?: getActivity()?.let { open(it, args.url) }
        if (page == null) {
            invoke.reject("The app is closed")
            return
        }

        running += invoke
        page.evaluateJavascript(args.script) { result ->
            if (running.remove(invoke)) invoke.resolve(JSObject().apply { put("result", result ?: "null") })
        }
    }

    fun show(invoke: Invoke) {
        if (invoke.parseArgs(ShowLyricsPageArgs::class.java).visible) {
            showDialog()
        } else {
            hideDialog()
        }
        invoke.resolve()
    }

    fun close() {
        hideDialog()
        webView?.let { page ->
            (page.parent as? ViewGroup)?.removeView(page)
            page.destroy()
        }
        webView = null
        running.forEach { it.reject("The page was closed") }
        running.clear()
    }

    // The page only runs scripts of the website and of Spicy Lyrics, which its policy ensures.
    @SuppressLint("SetJavaScriptEnabled")
    private fun open(activity: Activity, url: String): WebView {
        val page = WebView(activity)
        page.settings.javaScriptEnabled = true
        page.settings.domStorageEnabled = true
        page.settings.allowFileAccess = false
        page.settings.allowContentAccess = false
        page.setBackgroundColor(Color.TRANSPARENT)
        page.webViewClient = PageClient(Uri.parse(url).host)
        webView = page
        putAside(activity, page)
        page.loadUrl(url)

        return page
    }

    /** Pages that are not part of a window count as hidden, and the check may not run there. */
    private fun putAside(activity: Activity, page: WebView) {
        page.translationX = OUTSIDE
        page.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        page.isFocusable = false
        activity.addContentView(page, createLayout(activity))
    }

    private fun createLayout(activity: Activity): ViewGroup.LayoutParams {
        val density = activity.resources.displayMetrics.density

        return ViewGroup.LayoutParams((WIDTH * density).toInt(), (HEIGHT * density).toInt())
    }

    private fun showDialog() {
        val activity = getActivity()
        val page = webView
        if (activity == null || page == null || dialog != null || isDismissed) {
            return
        }

        (page.parent as? ViewGroup)?.removeView(page)
        page.translationX = 0f
        page.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        page.isFocusable = true
        dialog = Dialog(activity).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(page, createLayout(activity))
            // The back button or a tap beside it.
            setOnCancelListener {
                isDismissed = true
                hideDialog()
            }
            show()
        }
    }

    private fun hideDialog() {
        val shown = dialog ?: return
        dialog = null
        webView?.let { page ->
            (page.parent as? ViewGroup)?.removeView(page)
            getActivity()?.let { putAside(it, page) }
        }
        shown.dismiss()
    }

    private inner class PageClient(private val host: String?) : WebViewClient() {
        /** Links in the check must not replace the page. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
            request.isForMainFrame && request.url.host != host

        /** Android would end the app otherwise. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            close()
            return true
        }
    }

    private companion object {
        /** In density independent pixels. The box of the check is 300 wide. */
        const val WIDTH = 332
        const val HEIGHT = 200
        const val OUTSIDE = 100_000f
    }
}
