package me.adidotzip.music.android

import android.app.Activity
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebView
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowDialog

@RunWith(RobolectricTestRunner::class)
class LyricsPageTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val page = LyricsPage { activity }

    private fun findWebView(): WebView? {
        val content = activity.findViewById<ViewGroup>(android.R.id.content)
        return (0 until content.childCount).map(content::getChildAt).filterIsInstance<WebView>().singleOrNull()
    }

    private fun run(script: String) =
        FakePage().call(page::run, JSONObject().put("url", URL).put("script", script))

    private fun show(isVisible: Boolean) {
        FakePage().call(page::show, JSONObject().put("visible", isVisible))
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test
    fun `opens one page outside of the screen`() {
        run("first")
        val webView = findWebView()
        run("second")

        assertEquals(URL, shadowOf(webView).lastLoadedUrl)
        assertEquals("second", shadowOf(findWebView()).lastEvaluatedJavascript)
        assertTrue(webView!!.translationX > activity.resources.displayMetrics.widthPixels)
        assertNull(ShadowDialog.getLatestDialog())
    }

    @Test
    fun `shows the check in a dialog and puts the same page aside again`() {
        run("script")
        val webView = findWebView()
        show(true)
        val dialog = ShadowDialog.getLatestDialog()

        assertTrue(dialog.isShowing)
        assertEquals(0f, webView!!.translationX)
        assertNull(findWebView())

        show(false)
        assertFalse(dialog.isShowing)
        assertEquals(webView, findWebView())
    }

    @Test
    fun `does not ask again after the check was closed`() {
        run("script")
        show(true)
        ShadowDialog.getLatestDialog().cancel()
        shadowOf(Looper.getMainLooper()).idle()
        assertNotNull(findWebView())

        ShadowDialog.reset()
        show(true)
        assertNull(ShadowDialog.getLatestDialog())
    }

    @Test
    fun `opens the page again after it was closed`() {
        run("script")
        val webView = findWebView()
        val unanswered = run("unanswered")
        page.close()
        assertEquals(false, unanswered.isSuccess)
        assertTrue(shadowOf(webView).wasDestroyCalled())
        assertNull(findWebView())

        run("script")
        assertNotNull(findWebView())
    }

    private companion object {
        const val URL = "https://music.adi.rest/spicy-lyrics.html"
    }
}
