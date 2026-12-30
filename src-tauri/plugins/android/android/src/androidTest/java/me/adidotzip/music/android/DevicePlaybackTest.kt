package me.adidotzip.music.android

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.tauri.plugin.Invoke
import java.io.FileInputStream
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** What only a device can tell: real codecs, audio focus, media buttons and notifications. */
@RunWith(AndroidJUnit4::class)
class DevicePlaybackTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context: Context = instrumentation.targetContext
    private val page = FakePage()
    private lateinit var bridge: PlayerBridge
    private var revision = 0

    @Before
    fun connect() {
        instrumentation.runOnMainSync { bridge = PlayerBridge(context) }
        call({ bridge.connect(it) }, JSONObject().put("channel", "channel"))
    }

    @After
    fun stop() {
        send({ bridge.stop(it) })
        instrumentation.runOnMainSync { bridge.disconnect() }
    }

    private fun call(command: (Invoke) -> Unit, args: JSONObject): JSONObject {
        lateinit var answer: FakePage.Answer
        instrumentation.runOnMainSync { answer = page.call(command, args) }
        waitUntil("an answer") { answer.isSuccess != null }
        assertTrue(answer.data.toString(), answer.isSuccess!!)

        return answer.data
    }

    private fun send(command: (Invoke) -> Unit, args: JSONObject = JSONObject()) =
        call(command, args.put("revision", ++revision))

    private fun waitUntil(what: String, condition: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + TIMEOUT_MS
        while (!condition()) {
            if (SystemClock.uptimeMillis() > end) {
                throw AssertionError("Waited for $what, last state: ${page.messages.lastOrNull()}")
            }
            Thread.sleep(20)
        }
    }

    private fun waitForState(what: String, condition: (JSONObject) -> Boolean) =
        waitUntil(what) { page.messages.lastOrNull { it.getString("type") == "state" }?.let(condition) == true }

    private fun shell(command: String): String =
        instrumentation.uiAutomation.executeShellCommand(command).use { output ->
            FileInputStream(output.fileDescriptor).bufferedReader().readText()
        }

    private fun play(vararg milliseconds: Int) {
        val items = milliseconds.mapIndexed { index, duration ->
            createQueueItem(index + 1, createWaveFile(context, "song${index + 1}", duration).toURI().toString())
        }
        send({ bridge.playItem(it) }, JSONObject().put("item", items[0]).put("positionMs", 0).put("play", false))
        call({ bridge.syncQueue(it) }, JSONObject().put("items", JSONArray(items)).put("index", 0))
        // Only now, a slow device could finish the first song before it knows the others.
        send({ bridge.play(it) })
        waitForState("playback") { it.getBoolean("isAdvancing") }
    }

    @Test
    fun goesThroughTheQueueInRealTime() {
        play(4000, 30_000)
        val start = SystemClock.uptimeMillis()

        waitForState("the second song") { it.optInt("entryId") == 2 }

        val elapsed = SystemClock.uptimeMillis() - start
        assertTrue("The song of 4 seconds took $elapsed ms", elapsed in 2500..7000)
        val state = page.messages.last { it.getString("type") == "state" }
        assertTrue(state.getBoolean("isPlaying"))
    }

    @Test
    fun showsANotificationWithControls() {
        play(30_000)

        val manager = context.getSystemService(NotificationManager::class.java)
        waitUntil("the notification") { manager.activeNotifications.isNotEmpty() }
        val notification = manager.activeNotifications.single().notification
        assertEquals("Song 1", notification.extras.getCharSequence("android.title").toString())
        assertTrue(shell("dumpsys activity services ${context.packageName}").contains("isForeground=true"))
        assertTrue(shell("dumpsys media_session").contains(context.packageName))
    }

    @Test
    fun obeysMediaButtons() {
        play(30_000, 30_000)

        shell("cmd media_session dispatch pause")
        waitForState("the pause") { !it.getBoolean("isPlaying") }

        shell("cmd media_session dispatch next")
        waitForState("the next song") { it.optInt("entryId") == 2 }

        shell("cmd media_session dispatch play")
        waitForState("playback") { it.getBoolean("isAdvancing") }
    }

    @Test
    fun pausesWhileAnotherAppHasTheAudio() {
        play(30_000)
        val manager = context.getSystemService(AudioManager::class.java)
        val call = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).build(),
            )
            .setOnAudioFocusChangeListener {}
            .build()

        manager.requestAudioFocus(call)
        waitForState("the interruption") { !it.getBoolean("isPlaying") }

        manager.abandonAudioFocusRequest(call)
        waitForState("playback") { it.getBoolean("isAdvancing") }
    }

    @Test
    fun keepsPlayingWithTheEqualizer() {
        play(30_000)
        val bands = listOf(32.0, 1000.0, 16_000.0).map { EqualizerBand(it, 1.41, 6.0) }

        instrumentation.runOnMainSync {
            PlaybackStore.get(context).equalizer = EqualizerSettings(0.5, bands)
        }
        Thread.sleep(1500)
        val before = page.messages.last { it.getString("type") == "state" }
        send({ bridge.seek(it) }, JSONObject().put("positionMs", 10_000))
        waitForState("the new position") { it.getInt("positionMs") >= 10_000 && it.getBoolean("isAdvancing") }

        assertTrue(before.getBoolean("isAdvancing"))
        assertFalse(page.messages.any { it.getString("type") == "error" })
        instrumentation.runOnMainSync { PlaybackStore.get(context).equalizer = null }
    }

    private companion object {
        /** Emulators without hardware support are very slow. */
        const val TIMEOUT_MS = 60_000L
    }
}
