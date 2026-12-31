package me.adidotzip.music.android

import android.net.Uri
import android.util.Log
import androidx.annotation.OptIn
import androidx.annotation.VisibleForTesting
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import org.json.JSONObject

/** Where the audio of a song is right now. It is only served to the app that asked for it. */
class StreamLocation(val url: Uri, val userAgent: String, val client: Int) {
    private val expiresAt = (url.getQueryParameter("expire")?.toLongOrNull() ?: Long.MAX_VALUE / 1000) * 1000

    /** Leaves enough time to play the song. */
    val isFresh: Boolean
        get() = System.currentTimeMillis() < expiresAt - MIN_LIFETIME_MS

    private companion object {
        const val MIN_LIFETIME_MS = 10 * 60 * 1000L
    }
}

fun interface StreamResolver {
    /**
     * Asks as one of several clients, as not each of them gets every song. Returns nothing when
     * there is no such client and throws when it was refused. Waits for the network.
     */
    fun resolve(videoId: String, client: Int): StreamLocation?
}

/** The YouTube Music client of the app, see `android_streams.rs`. */
object RustStreamResolver : StreamResolver {
    init {
        // Loaded already, unless a media button started the app without its interface.
        System.loadLibrary("adi_music_lib")
    }

    override fun resolve(videoId: String, client: Int): StreamLocation? {
        val answer = JSONObject(resolveStream(videoId, client) ?: return null)
        if (answer.has("error")) {
            throw IOException(answer.getString("error"))
        }

        return StreamLocation(Uri.parse(answer.getString("url")), answer.getString("userAgent"), client)
    }

    @JvmStatic
    private external fun resolveStream(videoId: String, client: Int): String?
}

/**
 * Loads streamed songs, addressed as `adi-stream://youtube/<id>`. Their location is looked up
 * when they are played, because it expires after a few hours.
 */
@OptIn(UnstableApi::class)
class StreamDataSource private constructor(
    private val resolver: () -> StreamResolver,
    private val http: HttpDataSource,
    private val locations: MutableMap<String, StreamLocation>,
    private val favoriteClient: AtomicInteger,
) : BaseDataSource(true) {
    private lateinit var dataSpec: DataSpec
    private lateinit var location: StreamLocation
    private var uri: Uri? = null
    private var isTransferring = false
    private var position = 0L
    private var end = C.LENGTH_UNSET.toLong()

    override fun open(dataSpec: DataSpec): Long {
        if (dataSpec.uri.scheme != SCHEME) {
            throw IOException("Unknown address: ${dataSpec.uri}")
        }

        this.dataSpec = dataSpec
        uri = dataSpec.uri
        position = dataSpec.position
        end = if (dataSpec.length == C.LENGTH_UNSET.toLong()) dataSpec.length else position + dataSpec.length
        transferInitializing(dataSpec)
        locate(dataSpec.uri.lastPathSegment ?: throw IOException("No song was named"))
        readTotalLength()?.let { total ->
            end = if (end == C.LENGTH_UNSET.toLong()) total else minOf(end, total)
        }
        isTransferring = true
        transferStarted(dataSpec)

        return if (end == C.LENGTH_UNSET.toLong()) end else end - position
    }

    /** Asks one client after the other until the audio is really served. */
    private fun locate(videoId: String) {
        val known = locations[videoId]?.takeIf(StreamLocation::isFresh)
        if (known != null) {
            try {
                location = known
                return openPart()
            } catch (error: HttpDataSource.InvalidResponseCodeException) {
                locations.remove(videoId)
            }
        }

        // Songs are refused for the same reason as the one before, so what worked goes first.
        val favorite = favoriteClient.get()
        val clients = listOf(favorite) + (0..MAX_CLIENTS).filter { it != favorite }
        var failure: IOException? = null
        for (client in clients) {
            try {
                location = resolver().resolve(videoId, client) ?: break
                openPart()
                locations[videoId] = location
                favoriteClient.set(client)
                return
            } catch (error: IOException) {
                Log.w(TAG, "Client $client does not get $videoId: ${error.message}")
                // The first client is the most capable one, so its reason is the most accurate.
                if (failure == null || client == 0) {
                    failure = error
                }
            }
        }
        throw failure ?: IOException("Nobody serves this song")
    }

    /** YouTube slows down whoever requests a whole song at once. */
    private fun openPart() {
        http.close()
        val left = if (end == C.LENGTH_UNSET.toLong()) PART_BYTES else minOf(PART_BYTES, end - position)
        http.open(
            DataSpec.Builder()
                .setUri(location.url)
                .setPosition(position)
                .setLength(left)
                .setHttpRequestHeaders(mapOf("User-Agent" to location.userAgent))
                .build(),
        )
    }

    /** From a header such as `Content-Range: bytes 0-99/1234`. */
    private fun readTotalLength(): Long? = http.responseHeaders.entries
        .firstOrNull { it.key.equals("Content-Range", ignoreCase = true) }
        ?.value?.firstOrNull()?.substringAfterLast('/')?.toLongOrNull()

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) {
            return 0
        }
        if (position == end) {
            return C.RESULT_END_OF_INPUT
        }

        var count = http.read(buffer, offset, length)
        if (count == C.RESULT_END_OF_INPUT && end != C.LENGTH_UNSET.toLong()) {
            openPart()
            count = http.read(buffer, offset, length)
            if (count == C.RESULT_END_OF_INPUT) {
                throw IOException("The stream ended early")
            }
        }
        if (count > 0) {
            position += count
            bytesTransferred(count)
        }

        return count
    }

    override fun getUri(): Uri? = uri

    override fun close() {
        http.close()
        uri = null
        if (isTransferring) {
            isTransferring = false
            transferEnded()
        }
    }

    class Factory(
        private val http: HttpDataSource.Factory,
        /** Called on the first stream, playing local music needs none of this. */
        private val resolver: () -> StreamResolver = { RustStreamResolver },
    ) : DataSource.Factory {
        private val locations = ConcurrentHashMap<String, StreamLocation>()
        private val favoriteClient = AtomicInteger()

        @VisibleForTesting
        internal fun forgetLocations() = locations.clear()

        override fun createDataSource(): DataSource =
            StreamDataSource(resolver, http.createDataSource(), locations, favoriteClient)
    }

    companion object {
        const val SCHEME = "adi-stream"
        private const val PART_BYTES = 1024 * 1024L
        private const val MAX_CLIENTS = 10
        private const val TAG = "AdiStream"
    }
}
