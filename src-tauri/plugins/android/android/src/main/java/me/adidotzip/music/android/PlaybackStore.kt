package me.adidotzip.music.android

import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.util.AtomicFile
import android.util.Log
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** The queue as it was when the app was last used. */
class SavedQueue(val items: List<QueueItem>, val index: Int, val positionMs: Long)

class PlaybackOptions(
    val repeat: String = "none",
    val pauseAtEnd: Boolean = false,
    val speed: Float = 1f,
    val pitch: Float = 1f,
    val volume: Float = 1f,
)

/**
 * What playback needs to go on without the interface, which can be gone while music plays and
 * is not started by a media button. Shared by the service and the plugin, both run in the
 * process of the app.
 */
class PlaybackStore private constructor(context: Context) {
    private val queueFile = AtomicFile(File(context.filesDir, "playback-queue.json"))
    private val settings = context.getSharedPreferences("adi-playback", Context.MODE_PRIVATE)
    private val writer = Handler(HandlerThread("adi-playback-store").apply { start() }.looper)

    /** Called with new settings right away, on the thread that changed them. */
    var onEqualizerChange: ((EqualizerSettings?) -> Unit)? = null
    var onOptionsChange: ((PlaybackOptions) -> Unit)? = null

    var equalizer: EqualizerSettings? = readEqualizer()
        set(value) {
            field = value
            settings.edit().putString(EQUALIZER, value?.let(::encodeEqualizer)).apply()
            onEqualizerChange?.invoke(value)
        }

    var options: PlaybackOptions = readOptions()
        set(value) {
            field = value
            settings.edit()
                .putString(REPEAT, value.repeat)
                .putBoolean(PAUSE_AT_END, value.pauseAtEnd)
                .putFloat(SPEED, value.speed)
                .putFloat(PITCH, value.pitch)
                .putFloat(VOLUME, value.volume)
                .apply()
            onOptionsChange?.invoke(value)
        }

    /** Of several changes in a row only the last one is written. */
    fun saveQueue(queue: SavedQueue) {
        writer.removeCallbacksAndMessages(null)
        writer.postDelayed({ writeQueue(queue) }, WRITE_DELAY_MS)
    }

    fun readQueue(): SavedQueue? {
        val content = try {
            queueFile.readFully().decodeToString()
        } catch (_: IOException) {
            return null
        }

        return try {
            decodeQueue(content)
        } catch (error: JSONException) {
            Log.w(TAG, "The saved queue is damaged", error)
            null
        }
    }

    private fun writeQueue(queue: SavedQueue) {
        try {
            val stream = queueFile.startWrite()
            try {
                stream.write(encodeQueue(queue).encodeToByteArray())
                queueFile.finishWrite(stream)
            } catch (error: IOException) {
                queueFile.failWrite(stream)
                throw error
            }
        } catch (error: IOException) {
            Log.w(TAG, "The queue could not be saved", error)
        }
    }

    private fun readEqualizer(): EqualizerSettings? =
        settings.getString(EQUALIZER, null)?.let { content ->
            try {
                decodeEqualizer(content)
            } catch (error: JSONException) {
                Log.w(TAG, "The saved equalizer is damaged", error)
                null
            }
        }

    private fun readOptions() = PlaybackOptions(
        repeat = settings.getString(REPEAT, null) ?: "none",
        pauseAtEnd = settings.getBoolean(PAUSE_AT_END, false),
        speed = settings.getFloat(SPEED, 1f),
        pitch = settings.getFloat(PITCH, 1f),
        volume = settings.getFloat(VOLUME, 1f),
    )

    companion object {
        private const val TAG = "AdiPlaybackStore"
        private const val WRITE_DELAY_MS = 300L
        private const val EQUALIZER = "equalizer"
        private const val REPEAT = "repeat"
        private const val PAUSE_AT_END = "pauseAtEnd"
        private const val SPEED = "speed"
        private const val PITCH = "pitch"
        private const val VOLUME = "volume"

        @Volatile
        private var instance: PlaybackStore? = null

        fun get(context: Context): PlaybackStore = instance ?: synchronized(this) {
            instance ?: PlaybackStore(context.applicationContext).also { instance = it }
        }

        internal fun encodeQueue(queue: SavedQueue): String = JSONObject()
            .put("index", queue.index)
            .put("positionMs", queue.positionMs)
            .put("items", JSONArray(queue.items.map(QueueItem::toJson)))
            .toString()

        internal fun decodeQueue(content: String): SavedQueue? {
            val json = JSONObject(content)
            val items = json.getJSONArray("items")
            val index = json.getInt("index")
            if (index !in 0 until items.length()) {
                return null
            }

            return SavedQueue(
                List(items.length()) { QueueItem.from(items.getJSONObject(it)) },
                index,
                json.getLong("positionMs"),
            )
        }

        internal fun encodeEqualizer(equalizer: EqualizerSettings): String = JSONObject()
            .put("preamp", equalizer.preamp)
            .put(
                "bands",
                JSONArray(
                    equalizer.bands.map {
                        JSONObject()
                            .put("frequency", it.frequency)
                            .put("q", it.q)
                            .put("gain", it.gain)
                    },
                ),
            )
            .toString()

        internal fun decodeEqualizer(content: String): EqualizerSettings {
            val json = JSONObject(content)
            val bands = json.getJSONArray("bands")

            return EqualizerSettings(
                json.getDouble("preamp"),
                List(bands.length()) {
                    val band = bands.getJSONObject(it)
                    EqualizerBand(band.getDouble("frequency"), band.getDouble("q"), band.getDouble("gain"))
                },
            )
        }
    }
}
