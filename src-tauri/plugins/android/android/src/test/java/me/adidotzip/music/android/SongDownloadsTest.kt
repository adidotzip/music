package me.adidotzip.music.android

import android.net.Uri
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class SongDownloadsTest {
    private val context = RuntimeEnvironment.getApplication()
    private val folder = File(context.filesDir, "songs")
    private val song = byteArrayOf(0, 0, 0, 24) + "ftypM4A ".toByteArray() + ByteArray(300_000) { it.toByte() }

    private fun create(audio: ByteArray, onOpen: (DataSpec) -> Unit = {}) = SongDownloads(context) {
        object : DataSource by ByteArrayDataSource(audio) {
            private val source = ByteArrayDataSource(audio)
            override fun open(dataSpec: DataSpec): Long {
                onOpen(dataSpec)
                return source.open(dataSpec)
            }
            override fun read(buffer: ByteArray, offset: Int, length: Int) = source.read(buffer, offset, length)
            override fun close() = source.close()
        }
    }

    private fun FakePage.Answer.await(): FakePage.Answer {
        repeat(1000) {
            if (isSuccess != null) return this
            Thread.sleep(10)
        }
        throw AssertionError("No answer")
    }

    @Test
    fun `saves a song and tells the page where it is`() {
        var opened: Uri? = null
        val downloads = create(song) { opened = it.uri }

        val answer = FakePage().call(downloads::downloadSong, JSONObject().put("videoId", "dQw4w9WgXcQ")).await()

        assertEquals(true, answer.isSuccess)
        assertEquals("adi-stream://youtube/dQw4w9WgXcQ", opened.toString())
        assertEquals("m4a", answer.data.getString("extension"))
        assertEquals(song.size.toLong(), answer.data.getLong("size"))
        val file = File(Uri.parse(answer.data.getString("uri")).path!!)
        assertArrayEquals(song, file.readBytes())
        assertEquals(listOf("dQw4w9WgXcQ.m4a"), folder.list()!!.toList())
    }

    @Test
    fun `leaves nothing behind when a download fails`() {
        assertThrows(IOException::class.java) { create("<html>Sorry</html>".toByteArray()).download("dQw4w9WgXcQ") }
        assertThrows(IOException::class.java) {
            create(song) { throw IOException("Offline") }.download("dQw4w9WgXcQ")
        }
        assertEquals(0, folder.list()!!.size)
    }

    @Test
    fun `only accepts ids of videos`() {
        assertThrows(IOException::class.java) { create(song).download("../../databases") }
    }

    @Test
    fun `deletes downloads but no other files`() {
        val downloads = create(song)
        val file = downloads.download("dQw4w9WgXcQ")
        val other = File(context.filesDir, "other.m4a").apply { writeText("keep") }
        val uris = listOf(Uri.fromFile(file).toString(), Uri.fromFile(other).toString(), "file://${folder.path}/../other.m4a", "content://media/1")

        FakePage().call(downloads::deleteDownloads, JSONObject().put("uris", JSONArray(uris))).await()

        assertFalse(file.exists())
        assertTrue(other.exists())
    }
}
