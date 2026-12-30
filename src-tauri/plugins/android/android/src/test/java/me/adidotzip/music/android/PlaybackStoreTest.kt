package me.adidotzip.music.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class PlaybackStoreTest {
    @Test
    fun `restores the queue`() {
        val item = QueueItem().apply {
            entryId = 7
            trackId = 42
            uri = "content://music/a%20b"
            title = "Título \"1\""
            artist = "Artist"
            durationMs = 1234
        }

        val queue = PlaybackStore.decodeQueue(
            PlaybackStore.encodeQueue(SavedQueue(listOf(QueueItem(), item), 1, 99)),
        )!!

        assertEquals(99, queue.positionMs)
        val restored = queue.items[queue.index]
        assertEquals(item.toJson().toString(), restored.toJson().toString())
        assertNull(restored.album)
    }

    @Test
    fun `rejects a queue without its current song`() {
        assertNull(PlaybackStore.decodeQueue(PlaybackStore.encodeQueue(SavedQueue(emptyList(), 0, 0))))
    }

    @Test
    fun `restores the equalizer`() {
        val equalizer = PlaybackStore.decodeEqualizer(
            PlaybackStore.encodeEqualizer(
                EqualizerSettings(0.5, listOf(EqualizerBand(32.0, 1.41, -3.5))),
            ),
        )

        assertEquals(0.5, equalizer.preamp, 0.0)
        assertEquals(32.0, equalizer.bands[0].frequency, 0.0)
        assertEquals(-3.5, equalizer.bands[0].gain, 0.0)
    }
}
