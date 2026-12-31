package me.adidotzip.music.android

import android.content.ComponentName
import android.content.Context
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

@InvokeArg
class ConnectPlayerArgs {
    lateinit var channel: Channel
}

/** [revision] numbers what the interface asked for, so that it can tell older states apart. */
@InvokeArg
class PlayItemArgs {
    var revision: Long = 0
    lateinit var item: QueueItem
    var positionMs: Long = 0
    var play: Boolean = true
}

@InvokeArg
class SyncQueueArgs {
    var items: List<QueueItem> = emptyList()

    /** Which of the items plays. */
    var index: Int = 0
}

@InvokeArg
class RevisionArgs {
    var revision: Long = 0
}

@InvokeArg
class SeekArgs {
    var revision: Long = 0
    var positionMs: Long = 0
}

/**
 * Connects the interface to [PlaybackService]. States are sent when something changes and
 * never on a timer, the interface calculates the position in between.
 *
 * It uses the player itself. A [MediaController] keeps a copy of its state that lags behind, so
 * a new song could look like it had ended together with the one before. Here it only keeps the
 * service connected. Everything happens on the main thread.
 */
class PlayerBridge(private val context: Context) : Player.Listener {
    private var channel: Channel? = null
    private var connection: ListenableFuture<MediaController>? = null
    private var player: ExoPlayer? = null
    private var revision = 0L

    fun connect(invoke: Invoke) {
        channel = invoke.parseArgs(ConnectPlayerArgs::class.java).channel
        PlaybackService.onError = ::sendError
        withPlayer(invoke) { player ->
            val live = List(player.mediaItemCount) { QueueItem.from(player.getMediaItemAt(it)) }
            val saved = if (live.isEmpty()) PlaybackStore.get(context).readQueue() else null
            val items = JSArray()
            (saved?.items ?: live).forEach { items.put(it.toJson()) }

            invoke.resolve(
                createState(player).apply {
                    put("isLoaded", live.isNotEmpty())
                    put("items", items)
                    put("index", saved?.index ?: player.currentMediaItemIndex)
                    if (saved != null) {
                        put("positionMs", saved.positionMs)
                    }
                },
            )
        }
    }

    fun playItem(invoke: Invoke) {
        val args = invoke.parseArgs(PlayItemArgs::class.java)
        command(invoke, args.revision) { player ->
            val index = player.indexOf(args.item.entryId)
            if (index == C.INDEX_UNSET) {
                player.setMediaItem(args.item.toMediaItem(), args.positionMs)
            } else {
                player.seekTo(index, args.positionMs)
            }
            player.prepare()
            player.playWhenReady = args.play
        }
    }

    /** Replaces what surrounds the current song without interrupting it. */
    fun syncQueue(invoke: Invoke) {
        val args = invoke.parseArgs(SyncQueueArgs::class.java)
        withPlayer(invoke) { player ->
            val current = args.items.getOrNull(args.index)
            // Another song started in the meantime, the interface learns about it and tries again.
            if (current != null && player.currentMediaItem?.mediaId == current.entryId.toString()) {
                val index = player.currentMediaItemIndex
                val currentIds = player.mediaIds()
                val items = args.items.map(QueueItem::toMediaItem)
                // Back to front, so that the indexes of what comes earlier stay valid.
                player.replaceDifference(
                    currentIds.drop(index + 1), items.drop(args.index + 1), index + 1,
                )
                player.replaceDifference(currentIds.take(index), items.take(args.index), 0)
            }
            invoke.resolve()
        }
    }

    fun play(invoke: Invoke) {
        command(invoke, invoke.parseArgs(RevisionArgs::class.java).revision) { player ->
            if (player.playbackState == Player.STATE_IDLE) {
                player.prepare()
            }
            if (player.playbackState == Player.STATE_ENDED) {
                player.seekTo(0)
            }
            player.play()
        }
    }

    fun pause(invoke: Invoke) {
        command(invoke, invoke.parseArgs(RevisionArgs::class.java).revision, ExoPlayer::pause)
    }

    fun seek(invoke: Invoke) {
        val args = invoke.parseArgs(SeekArgs::class.java)
        command(invoke, args.revision) { it.seekTo(args.positionMs) }
    }

    fun stop(invoke: Invoke) {
        command(invoke, invoke.parseArgs(RevisionArgs::class.java).revision) { player ->
            player.stop()
            player.clearMediaItems()
        }
    }

    /** The interface goes away. The service lives on if it plays. */
    fun disconnect() {
        channel = null
        PlaybackService.onError = null
        follow(null)
        connection?.let(MediaController::releaseFuture)
        connection = null
    }

    private fun command(invoke: Invoke, revision: Long, action: (ExoPlayer) -> Unit) {
        withPlayer(invoke) { player ->
            Log.d(TAG, "$revision: ${invoke.command}")
            this.revision = revision
            action(player)
            invoke.resolve()
            // Also when nothing changed, the interface might have assumed something else.
            send(createState(player))
        }
    }

    private fun withPlayer(invoke: Invoke, action: (ExoPlayer) -> Unit) {
        val connection = connection ?: createConnection().also { connection = it }
        connection.addListener(
            {
                try {
                    Futures.getDone(connection)
                    val player = checkNotNull(PlaybackService.player) { "The service has ended" }
                    follow(player)
                    action(player)
                } catch (error: Exception) {
                    if (this.connection === connection) {
                        this.connection = null
                    }
                    invoke.reject("The player is not available: ${error.cause ?: error}", error)
                }
            },
            ContextCompat.getMainExecutor(context),
        )
    }

    private fun createConnection(): ListenableFuture<MediaController> {
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))

        return MediaController.Builder(context, token)
            .setListener(
                object : MediaController.Listener {
                    override fun onDisconnected(controller: MediaController) {
                        connection = null
                        follow(null)
                    }
                },
            )
            .buildAsync()
    }

    private fun follow(next: ExoPlayer?) {
        if (next !== player) {
            player?.removeListener(this)
            next?.addListener(this)
            player = next
        }
    }

    private fun sendError(title: String?, reason: String) {
        send(
            JSObject().apply {
                put("type", "error")
                put("title", title)
                put("reason", reason)
            },
        )
    }

    private var transition: String? = null
    private var isItemFinished = false

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        transition = when (reason) {
            Player.MEDIA_ITEM_TRANSITION_REASON_AUTO -> "auto"
            Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT -> "repeat"
            else -> null
        }
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        isItemFinished = reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM
    }

    /** Called once for everything that changed together, after the callbacks above. */
    override fun onEvents(player: Player, events: Player.Events) {
        if (!events.containsAny(
                Player.EVENT_MEDIA_ITEM_TRANSITION,
                Player.EVENT_PLAY_WHEN_READY_CHANGED,
                Player.EVENT_PLAYBACK_STATE_CHANGED,
                Player.EVENT_PLAYBACK_SUPPRESSION_REASON_CHANGED,
                Player.EVENT_IS_PLAYING_CHANGED,
                Player.EVENT_POSITION_DISCONTINUITY,
                Player.EVENT_PLAYBACK_PARAMETERS_CHANGED,
                Player.EVENT_TIMELINE_CHANGED,
            )
        ) {
            return
        }

        val state = createState(player)
        transition?.let { state.put("transition", it) }
        val hasEnded = events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED) &&
            player.playbackState == Player.STATE_ENDED
        state.put("isFinished", isItemFinished || hasEnded)
        transition = null
        isItemFinished = false
        send(state)
    }

    private fun send(message: JSObject) {
        channel?.send(message)
    }

    private fun createState(player: Player): JSObject {
        val item = player.currentMediaItem?.let(QueueItem::from)
        val isSuppressed =
            player.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE

        return JSObject().apply {
            put("type", "state")
            put("revision", revision)
            put("entryId", item?.entryId)
            put("trackId", item?.trackId)
            put(
                "isPlaying",
                player.playWhenReady && !isSuppressed &&
                    player.playbackState != Player.STATE_ENDED &&
                    player.playbackState != Player.STATE_IDLE,
            )
            /** Whether the position advances right now. */
            put("isAdvancing", player.isPlaying)
            put("isBuffering", player.playbackState == Player.STATE_BUFFERING)
            put("positionMs", player.currentPosition)
            put(
                "durationMs",
                player.duration.takeIf { it != C.TIME_UNSET } ?: item?.durationMs ?: 0,
            )
            put("speed", player.playbackParameters.speed.toDouble())
        }
    }

    private fun Player.mediaIds(): List<String> =
        List(mediaItemCount) { getMediaItemAt(it).mediaId }

    private fun Player.indexOf(entryId: Long): Int =
        mediaIds().indexOf(entryId.toString()).takeIf { it >= 0 } ?: C.INDEX_UNSET

    /** Keeps what both have in common, the next song might be loaded already. */
    private fun Player.replaceDifference(currentIds: List<String>, items: List<MediaItem>, offset: Int) {
        val change = findChange(currentIds, items.map(MediaItem::mediaId))
        if (change.removed > 0 || change.added > 0) {
            replaceMediaItems(
                offset + change.start,
                offset + change.start + change.removed,
                items.subList(change.start, change.start + change.added),
            )
        }
    }

    private companion object {
        const val TAG = "AdiPlayer"
    }
}
