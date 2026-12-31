package me.adidotzip.music.android

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import java.io.IOException
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class StreamDataSourceTest {
    private val audio = ByteArray(2_500_000) { (it * 31).toByte() }
    private val requests = mutableListOf<String>()
    private val asked = mutableListOf<Int>()
    private lateinit var server: MockWebServer

    /** Only serves the audio to the second client, and refuses it after [refuseAll] was set. */
    private var refuseAll = false

    @Before
    fun startServer() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val range = request.getHeader("Range")!!
                requests += "${request.getHeader("User-Agent")} $range"
                if (refuseAll || request.path != "/1") {
                    return MockResponse().setResponseCode(403)
                }

                val (start, last) = range.removePrefix("bytes=").split("-").map(String::toInt)
                val end = minOf(last, audio.size - 1)

                return MockResponse()
                    .setResponseCode(206)
                    .addHeader("Content-Range", "bytes $start-$end/${audio.size}")
                    .setBody(Buffer().write(audio, start, end - start + 1))
            }
        }
        server.start()
    }

    @After
    fun stopServer() = server.shutdown()

    private val factory = StreamDataSource.Factory(DefaultHttpDataSource.Factory()) {
        StreamResolver { videoId, client ->
            assertEquals("a-Video_1", videoId)
            asked += client
            when (client) {
                0 -> throw IOException("Sign in")
                in 1..2 -> StreamLocation(
                    Uri.parse(server.url("/${client - 1}").toString()), "app$client", client,
                )
                else -> null
            }
        }
    }

    @Test
    fun `can be closed when it could not be opened`() {
        refuseAll = true
        val meter = DefaultBandwidthMeter.Builder(RuntimeEnvironment.getApplication()).build()
        val source = factory.createDataSource().apply { addTransferListener(meter.transferListener) }

        assertThrows(IOException::class.java) { source.open(DataSpec(Uri.parse("adi-stream://youtube/a-Video_1"))) }
        source.close()
    }

    private fun load(position: Long = 0): ByteArray {
        val source = factory.createDataSource()
        val spec = DataSpec.Builder().setUri("adi-stream://youtube/a-Video_1").setPosition(position).build()
        val length = source.open(spec)
        assertEquals(audio.size - position, length)
        val result = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(65_536)
        while (true) {
            val count = source.read(buffer, 0, buffer.size)
            if (count == C.RESULT_END_OF_INPUT) {
                source.close()
                return result.toByteArray()
            }
            result.write(buffer, 0, count)
        }
    }

    @Test
    fun `loads a song in parts from the first client that gets it`() {
        assertArrayEquals(audio, load())

        assertEquals(listOf(0, 1, 2), asked)
        assertEquals(
            listOf("app1 bytes=0-1048575", "app2 bytes=0-1048575", "app2 bytes=1048576-2097151", "app2 bytes=2097152-2499999"),
            requests,
        )

        // Seeking does not ask again.
        assertArrayEquals(audio.copyOfRange(2_000_000, audio.size), load(2_000_000))
        assertEquals(3, asked.size)
    }

    @Test
    fun `asks the client that got the last song first`() {
        load()
        asked.clear()
        // As if another song was played.
        factory.forgetLocations()

        assertArrayEquals(audio, load())
        assertEquals(listOf(2), asked)
    }

    @Test
    fun `gives the reason of the first client when nobody gets it`() {
        refuseAll = true

        val error = assertThrows(IOException::class.java) { load() }

        assertEquals("Sign in", error.message)
        assertEquals(listOf(0, 1, 2, 3), asked)
    }
}
