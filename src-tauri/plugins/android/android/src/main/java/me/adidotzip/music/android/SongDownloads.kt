package me.adidotzip.music.android

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.Executors

@InvokeArg
class DownloadSongArgs {
    lateinit var videoId: String
}

@InvokeArg
class DeleteDownloadsArgs {
    var uris: List<String> = emptyList()
}

/**
 * Saves songs in the storage of the app, where no other app sees them. They go from the network
 * straight into the file, the web view only gets its address.
 */
@OptIn(UnstableApi::class)
class SongDownloads(
    private val context: Context,
    private val createSource: () -> DataSource = { Streams.createDataSource(context) },
) {
    private val folder = File(context.filesDir, "songs")

    /** The interface does not ask for more songs than this at once. */
    private val worker = Executors.newFixedThreadPool(MAX_DOWNLOADS)

    fun downloadSong(invoke: Invoke) {
        val videoId = invoke.parseArgs(DownloadSongArgs::class.java).videoId
        DownloadService.begin(context)
        worker.execute {
            try {
                val file = download(videoId)
                invoke.resolve(
                    JSObject().apply {
                        put("uri", Uri.fromFile(file).toString())
                        put("size", file.length())
                        put("lastModified", file.lastModified())
                        put("extension", file.extension)
                    },
                )
            } catch (error: Exception) {
                invoke.reject(error.message ?: error.toString(), "error", error)
            } finally {
                DownloadService.end(context)
            }
        }
    }

    fun deleteDownloads(invoke: Invoke) {
        val uris = invoke.parseArgs(DeleteDownloadsArgs::class.java).uris
        worker.execute {
            for (uri in uris) {
                val file = Uri.parse(uri).takeIf { it.scheme == "file" }?.path?.let(::File)?.canonicalFile
                if (file?.parentFile == folder.canonicalFile) {
                    file?.delete()
                }
            }
            invoke.resolve()
        }
    }

    internal fun download(videoId: String): File {
        if (!VIDEO_ID.matches(videoId)) {
            throw IOException("Invalid track identifier.")
        }

        folder.mkdirs()
        // Only a complete song gets its final name.
        val part = File(folder, "$videoId.part")
        try {
            val extension = load(videoId, part)
            val song = File(folder, "$videoId.$extension")
            if (!part.renameTo(song)) {
                throw IOException("The song could not be saved.")
            }

            return song
        } finally {
            part.delete()
        }
    }

    /** Returns the extension for the audio that was loaded. */
    private fun load(videoId: String, target: File): String {
        val source = createSource()
        try {
            val length = source.open(DataSpec(Uri.parse("${StreamDataSource.SCHEME}://youtube/$videoId")))
            if (length > MAX_BYTES) {
                throw IOException("This track is too large to store in the offline library.")
            }

            val buffer = ByteArray(BUFFER_BYTES)
            var extension: String? = null
            var total = 0L
            FileOutputStream(target).use { output ->
                while (true) {
                    val count = source.read(buffer, 0, buffer.size)
                    if (count == C.RESULT_END_OF_INPUT) {
                        break
                    }
                    extension = extension ?: getExtension(buffer, count)
                    output.write(buffer, 0, count)
                    total += count
                }
            }
            if (total == 0L || (length != C.LENGTH_UNSET.toLong() && total != length)) {
                throw IOException("The audio download ended early.")
            }

            return extension ?: throw IOException("The audio download ended early.")
        } finally {
            source.close()
        }
    }

    companion object {
        /** `CONCURRENT_DOWNLOADS` in `playlist-import.ts`, and one that the listener starts meanwhile. */
        private const val MAX_DOWNLOADS = 3
        private const val BUFFER_BYTES = 64 * 1024
        private const val MAX_BYTES = 300 * 1024 * 1024L
        private const val SIGNATURE_BYTES = 8
        private val VIDEO_ID = Regex("[A-Za-z0-9_-]{6,20}")
        private val WEBM = byteArrayOf(0x1A, 0x45, 0xDF.toByte(), 0xA3.toByte())

        /** By its content, which also tells audio from an error page. */
        internal fun getExtension(start: ByteArray, count: Int): String = when {
            count >= SIGNATURE_BYTES && String(start, 4, 4, Charsets.ISO_8859_1) == "ftyp" -> "m4a"
            count >= WEBM.size && start.copyOf(WEBM.size).contentEquals(WEBM) -> "webm"
            else -> throw IOException("YouTube answered with a page instead of audio.")
        }
    }
}
