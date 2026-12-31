package me.adidotzip.music.android

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.UriPermission
import android.database.Cursor
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import java.io.FileNotFoundException
import java.util.concurrent.Executors

@InvokeArg
class PickDirectoryArgs {
    /** Where the picker opens, to select a folder again that lost its permission. */
    var initialUri: String? = null
}

@InvokeArg
class ListAudioFilesArgs {
    lateinit var uri: String

    /** With their dots, in lower case. */
    var extensions: List<String> = emptyList()
}

@InvokeArg
class ReleaseAccessArgs {
    var uris: List<String> = emptyList()
}

@InvokeArg
class OpenFileArgs {
    lateinit var uri: String
}

/**
 * Finds and opens music through the Storage Access Framework. The listener picks folders or
 * files, and the app keeps the permission for exactly these. Nothing is copied.
 */
class LibraryAccess(private val context: Context) {
    private val resolver: ContentResolver = context.contentResolver

    /** Providers can be slow, the main thread must not wait for them. */
    private val worker = Executors.newFixedThreadPool(4)

    fun createDirectoryIntent(invoke: Invoke): Intent {
        val initialUri = invoke.parseArgs(PickDirectoryArgs::class.java).initialUri

        return Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(PERSISTABLE_READ)
            if (initialUri != null) {
                val tree = Uri.parse(initialUri)
                putExtra(
                    DocumentsContract.EXTRA_INITIAL_URI,
                    DocumentsContract.buildDocumentUriUsingTree(
                        tree, DocumentsContract.getTreeDocumentId(tree),
                    ),
                )
            }
        }
    }

    fun createFilesIntent(): Intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "audio/*"
        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        addFlags(PERSISTABLE_READ)
    }

    /** Resolves with nothing when the picker was closed. */
    fun directoryPicked(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data ?: return invoke.resolve()
        runInBackground(invoke) {
            resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            val root = DocumentsContract.buildDocumentUriUsingTree(
                uri, DocumentsContract.getTreeDocumentId(uri),
            )
            val name = query(root, arrayOf(Document.COLUMN_DISPLAY_NAME)) { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }

            JSObject().apply {
                put("uri", uri.toString())
                put("name", name ?: uri.lastPathSegment)
            }
        }
    }

    fun filesPicked(invoke: Invoke, result: ActivityResult) {
        val data = result.data ?: return invoke.resolve()
        val clip = data.clipData
        val uris = if (clip == null) {
            listOfNotNull(data.data)
        } else {
            List(clip.itemCount) { clip.getItemAt(it).uri }
        }
        runInBackground(invoke) {
            val known = resolver.persistedUriPermissions.map(UriPermission::getUri).toSet()
            // Above its limit, Android silently takes away the oldest permissions.
            val free = MAX_PERMISSIONS - known.size
            val new = uris.filter { it !in known }
            val accepted = uris.filter { it in known } + new.take(free.coerceAtLeast(0))
            val files = JSArray()
            for (uri in accepted) {
                resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                describeFile(uri)?.let(files::put)
            }

            JSObject().apply {
                put("files", files)
                put("skipped", uris.size - accepted.size)
            }
        }
    }

    fun listAudioFiles(invoke: Invoke) {
        val args = invoke.parseArgs(ListAudioFilesArgs::class.java)
        runInBackground(invoke) {
            val files = JSArray()
            forEachFile(Uri.parse(args.uri)) { uri, name, size, lastModified ->
                if (args.extensions.any { name.endsWith(it, ignoreCase = true) }) {
                    files.put(createFile(uri, name, size, lastModified))
                }
            }

            JSObject().apply { put("files", files) }
        }
    }

    fun releaseAccess(invoke: Invoke) {
        val args = invoke.parseArgs(ReleaseAccessArgs::class.java)
        runInBackground(invoke) {
            for (uri in args.uris) {
                try {
                    resolver.releasePersistableUriPermission(
                        Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION,
                    )
                } catch (_: SecurityException) {
                    // It was revoked before.
                }
            }
            null
        }
    }

    /** The receiver owns the descriptor and has to close it. */
    fun openFile(invoke: Invoke) {
        val args = invoke.parseArgs(OpenFileArgs::class.java)
        runInBackground(invoke) {
            val descriptor = resolver.openFileDescriptor(Uri.parse(args.uri), "r")
                ?: throw FileNotFoundException(args.uri)

            JSObject().apply { put("fd", descriptor.detachFd()) }
        }
    }

    /** For formats whose tags the Rust side does not know, such as WebM. */
    fun readBasicTags(invoke: Invoke) {
        val args = invoke.parseArgs(OpenFileArgs::class.java)
        runInBackground(invoke) {
            val retriever = MediaMetadataRetriever()
            try {
                retriever.setDataSource(context, Uri.parse(args.uri))
                val artist = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)
                val duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)

                JSObject().apply {
                    put("title", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE))
                    put("album", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM))
                    put("artists", JSArray().apply { artist?.let(::put) })
                    put("duration", (duration?.toDoubleOrNull() ?: 0.0) / 1000)
                }
            } finally {
                retriever.release()
            }
        }
    }

    private fun describeFile(uri: Uri): JSObject? = query(uri, null) { cursor ->
        val name = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        val size = cursor.getColumnIndex(OpenableColumns.SIZE)
        val lastModified = cursor.getColumnIndex(Document.COLUMN_LAST_MODIFIED)
        if (name >= 0 && cursor.moveToFirst()) {
            createFile(
                uri,
                cursor.getString(name) ?: return@query null,
                if (size >= 0) cursor.getLong(size) else 0,
                if (lastModified >= 0) cursor.getLong(lastModified) else 0,
            )
        } else {
            null
        }
    }

    private fun createFile(uri: Uri, name: String, size: Long, lastModified: Long) =
        JSObject().apply {
            put("uri", uri.toString())
            put("name", name)
            // Some providers do not know the size, but a file without one counts as missing.
            put("size", size.coerceAtLeast(1))
            put("lastModified", lastModified)
        }

    /**
     * Fails as a whole when any folder cannot be read. The library would take the files in it
     * for deleted otherwise.
     */
    private fun forEachFile(tree: Uri, action: (Uri, String, Long, Long) -> Unit) {
        val pending = ArrayDeque(listOf(DocumentsContract.getTreeDocumentId(tree)))
        val visited = HashSet(pending)
        while (true) {
            val folder = pending.removeFirstOrNull() ?: return
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder)
            query(children, FILE_COLUMNS) { cursor ->
                while (cursor.moveToNext()) {
                    val id = cursor.getString(0) ?: continue
                    val name = cursor.getString(1) ?: continue
                    if (name.startsWith(".")) {
                        continue
                    }
                    if (cursor.getString(2) == Document.MIME_TYPE_DIR) {
                        if (visited.add(id)) {
                            pending.add(id)
                        }
                    } else {
                        action(
                            DocumentsContract.buildDocumentUriUsingTree(tree, id),
                            name,
                            cursor.getLong(3),
                            cursor.getLong(4),
                        )
                    }
                }
            }
        }
    }

    private fun <T> query(uri: Uri, columns: Array<String>?, read: (Cursor) -> T): T {
        val cursor = resolver.query(uri, columns, null, null, null)
            ?: throw FileNotFoundException(uri.toString())

        return cursor.use(read)
    }

    private fun runInBackground(invoke: Invoke, action: () -> JSObject?) {
        worker.execute {
            try {
                invoke.resolve(action())
            } catch (error: SecurityException) {
                invoke.reject(error.message, "permission-denied", error)
            } catch (error: FileNotFoundException) {
                invoke.reject(error.message, "not-found", error)
            } catch (error: IllegalArgumentException) {
                // What providers throw for documents that are gone.
                invoke.reject(error.message, "not-found", error)
            } catch (error: Exception) {
                invoke.reject(error.message ?: error.toString(), "error", error)
            }
        }
    }

    private companion object {
        const val PERSISTABLE_READ =
            Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION

        val FILE_COLUMNS = arrayOf(
            Document.COLUMN_DOCUMENT_ID,
            Document.COLUMN_DISPLAY_NAME,
            Document.COLUMN_MIME_TYPE,
            Document.COLUMN_SIZE,
            Document.COLUMN_LAST_MODIFIED,
        )

        /** Android allows 512 since version 11 and 128 before, some are left for folders. */
        val MAX_PERMISSIONS = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) 480 else 112
    }
}
