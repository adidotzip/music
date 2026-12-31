package me.adidotzip.music.android

import android.content.Context
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationContext
import com.fasterxml.jackson.databind.JsonDeserializer
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.module.SimpleModule
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.json.JSONObject

/** Calls commands like the page does and collects what they send back. */
class FakePage {
    val messages: MutableList<JSONObject> = java.util.concurrent.CopyOnWriteArrayList()

    private val mapper = ObjectMapper().apply {
        registerModule(
            SimpleModule().addDeserializer(
                Channel::class.java,
                object : JsonDeserializer<Channel>() {
                    override fun deserialize(parser: JsonParser, context: DeserializationContext): Channel {
                        parser.valueAsString
                        return Channel(1, { messages += JSONObject(it) }, this@apply)
                    }
                },
            ),
        )
    }

    class Answer {
        @Volatile
        var isSuccess: Boolean? = null

        @Volatile
        var data = JSONObject()
    }

    fun call(command: (Invoke) -> Unit, args: JSONObject): Answer {
        val answer = Answer()
        val respond = { callback: Long, data: String ->
            answer.data = if (data == "null") JSONObject() else JSONObject(data)
            answer.isSuccess = callback == SUCCESS
        }
        command(Invoke(0, "", SUCCESS, FAILURE, respond, args.toString(), mapper))

        return answer
    }

    private companion object {
        const val SUCCESS = 1L
        const val FAILURE = 2L
    }
}

/** Silence as 16 bit mono. */
fun createWaveFile(context: Context, name: String, milliseconds: Int): File {
    val rate = 8000
    val length = rate * milliseconds / 1000 * 2
    val wav = ByteBuffer.allocate(44 + length).order(ByteOrder.LITTLE_ENDIAN)
    wav.put("RIFF".toByteArray()).putInt(36 + length).put("WAVEfmt ".toByteArray())
    wav.putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
    wav.put("data".toByteArray()).putInt(length)

    return File(context.cacheDir, "$name.wav").apply { writeBytes(wav.array()) }
}

fun createQueueItem(entryId: Int, uri: String): JSONObject = JSONObject()
    .put("entryId", entryId)
    .put("trackId", entryId * 10)
    .put("uri", uri)
    .put("title", "Song $entryId")
    .put("artist", "Artist")
    .put("durationMs", 1)
