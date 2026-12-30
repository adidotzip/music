package me.adidotzip.music.android

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

private const val AUTHORITY = "com.android.externalstorage.documents"

/** Folders of a storage, by document id. A folder without an entry cannot be read. */
private var folders = mapOf<String, List<Pair<String, String>>>()

class FakeStorage : ContentProvider() {
    override fun onCreate() = true

    override fun query(
        uri: Uri,
        columns: Array<String>?,
        selection: String?,
        arguments: Array<String>?,
        order: String?,
    ): Cursor {
        val folder = DocumentsContract.getDocumentId(uri)
        val children = folders[folder] ?: throw SecurityException("No access to $folder")

        return MatrixCursor(columns).apply {
            for ((name, type) in children) {
                addRow(arrayOf("$folder/$name", name, type, 10L, 20L))
            }
        }
    }

    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, arguments: Array<String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, arguments: Array<String>?) = 0
}

@RunWith(RobolectricTestRunner::class)
class LibraryAccessTest {
    private val library = LibraryAccess(RuntimeEnvironment.getApplication())

    @Before
    fun setUp() {
        Robolectric.setupContentProvider(FakeStorage::class.java, AUTHORITY)
    }

    private fun list(): Pair<Boolean, JSONObject> {
        val answer = FakePage().call(
            library::listAudioFiles,
            JSONObject()
                .put("uri", DocumentsContract.buildTreeDocumentUri(AUTHORITY, "primary:Music").toString())
                .put("extensions", JSONArray(listOf(".mp3", ".flac"))),
        )
        repeat(1000) {
            answer.isSuccess?.let { return it to answer.data }
            Thread.sleep(10)
        }
        throw AssertionError("No answer")
    }

    @Test
    fun `finds music in nested folders`() {
        folders = mapOf(
            "primary:Music" to listOf(
                "a.mp3" to "audio/mpeg",
                "cover.jpg" to "image/jpeg",
                "Rock & Roll" to Document.MIME_TYPE_DIR,
                ".hidden" to Document.MIME_TYPE_DIR,
            ),
            "primary:Music/Rock & Roll" to listOf("B.FLAC" to "audio/flac", ".c.mp3" to "audio/mpeg"),
        )

        val (isSuccess, answer) = list()
        val files = answer.getJSONArray("files").let { files ->
            List(files.length()) { files.getJSONObject(it) }
        }

        assertEquals(true, isSuccess)
        assertEquals(listOf("a.mp3", "B.FLAC"), files.map { it.getString("name") })
        assertEquals(
            "primary:Music/Rock & Roll/B.FLAC",
            DocumentsContract.getDocumentId(Uri.parse(files[1].getString("uri"))),
        )
        assertEquals(10, files[1].getInt("size"))
        assertEquals(20, files[1].getInt("lastModified"))
    }

    @Test
    fun `fails as a whole when a folder cannot be read`() {
        folders = mapOf(
            "primary:Music" to listOf("a.mp3" to "audio/mpeg", "Rock" to Document.MIME_TYPE_DIR),
        )

        val (isSuccess, answer) = list()

        assertEquals(false, isSuccess)
        assertEquals("permission-denied", answer.getString("code"))
    }
}
