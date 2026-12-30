package me.adidotzip.music.android

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import app.tauri.annotation.InvokeArg
import org.json.JSONObject

/** A row of the queue. The counterpart is `NativeQueueItem` in `src/lib/platform/native-player.ts`. */
@InvokeArg
class QueueItem {
    /** Identity of the row, the same song can be queued several times. */
    var entryId: Long = 0
    var trackId: Long = 0
    var uri: String = ""
    var title: String = ""
    var artist: String? = null
    var album: String? = null
    var durationMs: Long = 0

    /** The cover is missing on purpose, the player finds it in the file itself. */
    fun toMediaItem(): MediaItem {
        val metadata = MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(artist)
            .setAlbumTitle(album)
            .setIsPlayable(true)
            .setIsBrowsable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .setExtras(
                Bundle().apply {
                    putLong(TRACK_ID, trackId)
                    putLong(DURATION, durationMs)
                },
            )
            .build()

        return MediaItem.Builder()
            .setMediaId(entryId.toString())
            // The address in `setUri` never leaves a process, so a media controller drops it.
            .setRequestMetadata(
                MediaItem.RequestMetadata.Builder().setMediaUri(Uri.parse(uri)).build(),
            )
            .setMediaMetadata(metadata)
            .build()
    }

    fun toJson(): JSONObject = JSONObject()
        .put("entryId", entryId)
        .put("trackId", trackId)
        .put("uri", uri)
        .put("title", title)
        .put("artist", artist)
        .put("album", album)
        .put("durationMs", durationMs)

    companion object {
        private const val TRACK_ID = "trackId"
        private const val DURATION = "durationMs"

        fun from(item: MediaItem): QueueItem {
            val metadata = item.mediaMetadata

            return QueueItem().apply {
                entryId = item.mediaId.toLongOrNull() ?: -1
                trackId = metadata.extras?.getLong(TRACK_ID) ?: -1
                durationMs = metadata.extras?.getLong(DURATION) ?: 0
                uri = item.requestMetadata.mediaUri?.toString().orEmpty()
                title = metadata.title?.toString().orEmpty()
                artist = metadata.artist?.toString()
                album = metadata.albumTitle?.toString()
            }
        }

        fun from(json: JSONObject): QueueItem = QueueItem().apply {
            entryId = json.getLong("entryId")
            trackId = json.getLong("trackId")
            uri = json.getString("uri")
            title = json.optString("title")
            artist = json.optionalString("artist")
            album = json.optionalString("album")
            durationMs = json.optLong("durationMs")
        }

        private fun JSONObject.optionalString(name: String): String? =
            if (isNull(name)) null else optString(name)
    }
}
