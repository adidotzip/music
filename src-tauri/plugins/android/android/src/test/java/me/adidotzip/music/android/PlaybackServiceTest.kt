package me.adidotzip.music.android

import android.app.Notification
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ResolveInfo
import android.content.pm.ServiceInfo
import android.os.Looper
import android.os.SystemClock
import app.tauri.plugin.Invoke
import android.net.Uri
import java.io.File
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import kotlin.random.Random
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ServiceController
import org.robolectric.shadows.ShadowSystemClock

/** Runs the real player and media session, only the speaker is missing. */
@RunWith(RobolectricTestRunner::class)
class PlaybackServiceTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private val page = FakePage()
    private val messages = page.messages
    private lateinit var service: ServiceController<PlaybackService>
    private lateinit var bridge: PlayerBridge
    private var revision = 0

    @Before
    fun startService() {
        // It would keep the thread and the files of the previous test.
        PlaybackStore::class.java.getDeclaredField("instance").apply { isAccessible = true }.set(null, null)
        val name = ComponentName(context, PlaybackService::class.java)
        service = Robolectric.buildService(PlaybackService::class.java).create()
        shadowOf(context.packageManager).addResolveInfoForIntent(
            Intent("androidx.media3.session.MediaSessionService").setPackage(context.packageName),
            ResolveInfo().apply {
                serviceInfo = ServiceInfo().apply {
                    packageName = context.packageName
                    this.name = name.className
                }
            },
        )
        shadowOf(RuntimeEnvironment.getApplication()).setComponentNameAndServiceForBindService(
            name,
            service.get().onBind(Intent("androidx.media3.session.MediaSessionService").setComponent(name)),
        )
        bridge = PlayerBridge(context)
    }

    @After
    fun stopService() {
        bridge.disconnect()
        service.destroy()
    }

    private fun createItem(entryId: Int, milliseconds: Int = 60_000): JSONObject =
        createItem(entryId, createWaveFile(context, "song$entryId", milliseconds))

    private fun createItem(entryId: Int, file: File) = createQueueItem(entryId, file.toURI().toString())

    private fun call(command: (Invoke) -> Unit, args: JSONObject): JSONObject {
        val answer = page.call(command, args)
        waitUntil("an answer") { answer.isSuccess != null }
        assertTrue(answer.data.toString(), answer.isSuccess!!)

        return answer.data
    }

    private fun waitUntil(what: String, condition: () -> Boolean) {
        repeat(4000) {
            if (condition()) {
                return
            }
            // The player runs on a thread of its own, but on the clock of the test.
            ShadowSystemClock.advanceBy(java.time.Duration.ofMillis(10))
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(1)
        }
        throw AssertionError("Waited for $what at ${SystemClock.uptimeMillis()}, last state: ${messages.lastOrNull()}")
    }

    private fun connect() = call(bridge::connect, JSONObject().put("channel", "channel"))

    private fun load(item: JSONObject, positionMs: Int = 0) = call(
        bridge::playItem,
        JSONObject()
            .put("revision", ++revision)
            .put("item", item)
            .put("positionMs", positionMs)
            .put("play", false),
    )

    private fun play() = call(bridge::play, JSONObject().put("revision", ++revision))

    /** The speaker takes songs as fast as they come, so everything is queued before it starts. */
    private fun playAll(vararg items: JSONObject) {
        load(items[0])
        sync(0, *items)
        play()
    }

    private fun sync(index: Int, vararg items: JSONObject) =
        call(bridge::syncQueue, JSONObject().put("items", JSONArray(items.toList())).put("index", index))

    private fun waitForState(what: String, condition: (JSONObject) -> Boolean): JSONObject {
        waitUntil(what) { messages.any(condition) }

        return messages.first(condition)
    }

    private fun waitForPlayback() = waitForState("playback") { it.optBoolean("isAdvancing") }

    private fun queuedIds() = connect().getJSONArray("items").let { items ->
        List(items.length()) { items.getJSONObject(it).getInt("entryId") }
    }

    @Test
    fun `goes through the queue on its own`() {
        connect()
        playAll(createItem(1, 2000), createItem(2, 2000))

        val next = waitForState("the second song") { it.optInt("entryId") == 2 }
        assertEquals("auto", next.getString("transition"))
        assertTrue(next.getBoolean("isPlaying"))
        assertEquals(revision, next.getInt("revision"))

        val end = waitForState("the end") { it.optBoolean("isFinished") }
        assertEquals(2, end.getInt("entryId"))
        assertFalse(end.getBoolean("isPlaying"))
        assertEquals(2000, end.getInt("durationMs"))
    }

    private fun loadPaused(entryId: Int) {
        load(createItem(entryId), positionMs = 30_000)
        waitUntil("the song") {
            messages.last().let { it.optInt("durationMs") == 60_000 && !it.getBoolean("isBuffering") }
        }
    }

    @Test
    fun `changes the queue around the current song`() {
        connect()
        loadPaused(2)
        sync(1, createItem(1), createItem(2), createItem(3))
        assertEquals(listOf(1, 2, 3), queuedIds())

        val before = messages.size
        sync(0, createItem(2), createItem(4), createItem(3))
        assertEquals(listOf(2, 4, 3), queuedIds())

        // Sent before the interface knew what plays.
        sync(0, createItem(9), createItem(8))
        assertEquals(listOf(2, 4, 3), queuedIds())

        val state = connect()
        assertEquals(2, state.getInt("entryId"))
        assertEquals(30_000, state.getInt("positionMs"))
        assertTrue("The song was loaded again", messages.drop(before).none { it.getBoolean("isBuffering") })
    }

    @Test
    fun `ends with the last of many quick changes`() {
        connect()
        loadPaused(0)
        val items = List(12) { createItem(it) }
        val random = Random(1)

        repeat(60) { round ->
            val queue = items.shuffled(random).take(1 + random.nextInt(items.size)).filter { it !== items[0] }
            val index = random.nextInt(queue.size + 1)
            val rows = queue.take(index) + items[0] + queue.drop(index)
            sync(index, *rows.toTypedArray())

            assertEquals("round $round", rows.map { it.getInt("entryId") }, queuedIds())
            assertEquals("round $round", index, connect().getInt("index"))
        }
        assertEquals(30_000, connect().getInt("positionMs"))
    }

    @Test
    fun `skips a missing file and says so`() {
        connect()
        playAll(createItem(1, 1000), createItem(2, File(context.cacheDir, "missing.wav")), createItem(3))

        waitForState("the third song") { it.optInt("entryId") == 3 && it.optBoolean("isAdvancing") }

        val error = messages.single { it.getString("type") == "error" }
        assertEquals("not-found", error.getString("reason"))
        assertEquals("Song 2", error.getString("title"))
    }

    @Test
    fun `pauses after each song when it should`() {
        connect()
        PlaybackStore.get(context).options = PlaybackOptions(pauseAtEnd = true)
        playAll(createItem(1, 1000), createItem(2))

        val state = waitForState("the pause") { it.optBoolean("isFinished") }

        assertEquals(1, state.getInt("entryId"))
        assertFalse(state.getBoolean("isPlaying"))
        PlaybackStore.get(context).options = PlaybackOptions()
    }

    @Test
    fun `goes on when the interface is gone`() {
        connect()
        playAll(createItem(1, 2000), createItem(2))
        waitForPlayback()

        bridge.disconnect()
        ShadowSystemClock.advanceBy(java.time.Duration.ofMillis(10))
        bridge = PlayerBridge(context)

        waitUntil("the second song") { connect().optInt("entryId") == 2 }
        val state = connect()
        assertTrue(state.getBoolean("isLoaded"))
        assertTrue(state.getBoolean("isPlaying"))
        assertEquals(1, state.getInt("index"))
    }

    @Test
    fun `changes from a file to a stream and back`() {
        val audio = createWaveFile(context, "stream", 60_000).readBytes()
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val (start, last) = request.getHeader("Range")!!.removePrefix("bytes=").split("-").map(String::toInt)
                val end = minOf(last, audio.size - 1)

                return MockResponse()
                    .setResponseCode(206)
                    .addHeader("Content-Range", "bytes $start-$end/${audio.size}")
                    .setBody(Buffer().write(audio, start, end - start + 1))
            }
        }
        val url = Uri.parse(server.url("/song").toString())
        PlaybackService.streamResolver = { StreamResolver { _, client -> StreamLocation(url, "app", client) } }
        connect()
        loadPaused(1)

        call(
            bridge::playItem,
            JSONObject()
                .put("revision", ++revision)
                .put("item", createQueueItem(2, "adi-stream://youtube/id"))
                .put("positionMs", 0)
                .put("play", true),
        )
        waitForState("the stream") { it.optInt("entryId") == 2 && it.optBoolean("isAdvancing") }

        loadPaused(3)
        server.shutdown()
        assertTrue(messages.none { it.getString("type") == "error" })
    }

    @Test
    fun `does not take a song that still loads for a finished one`() {
        PlaybackService.streamResolver = { StreamResolver { _, _ -> throw java.io.IOException("Not now") } }
        connect()
        playAll(createItem(1, 1000))
        waitForState("the end") { it.optBoolean("isFinished") }

        val before = messages.size
        call(
            bridge::playItem,
            JSONObject()
                .put("revision", ++revision)
                .put("item", createQueueItem(2, "adi-stream://youtube/unknown"))
                .put("play", true),
        )
        sync(0, createQueueItem(2, "adi-stream://youtube/unknown"), createItem(3))
        waitUntil("the error") { messages.any { it.getString("type") == "error" } }

        assertTrue(messages.drop(before).none { it.optInt("entryId") == 2 && it.optBoolean("isFinished") })
    }

    @Test
    fun `starts another song at the moment one ends`() {
        connect()
        for (round in 0 until 12) {
            val ending = 100 + round * 2
            playAll(createItem(ending, 200))
            // A little later in each round, until the end was reported.
            repeat(round) {
                ShadowSystemClock.advanceBy(java.time.Duration.ofMillis(10))
                Thread.sleep(3)
                if (it % 2 == 0) shadowOf(Looper.getMainLooper()).idle()
            }
            load(createItem(ending + 1), positionMs = 1000)
            waitUntil("the next song") {
                messages.last().let { it.optInt("entryId") == ending + 1 && it.optInt("durationMs") == 60_000 && !it.optBoolean("isBuffering") }
            }
            assertEquals(1000, connect().getInt("positionMs"))
            assertTrue(messages.none { it.optInt("entryId") == ending + 1 && it.optBoolean("isFinished") })
        }
    }

    @Test
    fun `tells the system what plays`() {
        connect()
        playAll(createItem(1))
        waitForPlayback()

        val manager = context.getSystemService(NotificationManager::class.java)
        waitUntil("the notification") { shadowOf(service.get()).lastForegroundNotification != null }
        val notification = shadowOf(service.get()).lastForegroundNotification

        assertEquals("Song 1", notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertEquals("Artist", notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
        assertTrue(notification.extras.containsKey(Notification.EXTRA_MEDIA_SESSION))
        assertTrue(notification.actions.size >= 2)
        assertEquals(1, manager.notificationChannels.size)
    }

    @Test
    fun `remembers queue and position for the next start`() {
        connect()
        loadPaused(1)
        sync(0, createItem(1), createItem(2))
        call(bridge::seek, JSONObject().put("revision", ++revision).put("positionMs", 40_000))

        waitUntil("the saved position") {
            // Saving happens on a thread that also follows the clock of the test.
            (PlaybackStore.get(context).readQueue()?.positionMs ?: 0) >= 40_000
        }

        val queue = PlaybackStore.get(context).readQueue()!!
        assertEquals(listOf(1L, 2L), queue.items.map { it.entryId })
        assertEquals(0, queue.index)
    }
}
