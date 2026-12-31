package me.adidotzip.music.android

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Log
import androidx.annotation.OptIn
import androidx.annotation.VisibleForTesting
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * Owns the only player of the app. It plays a part of the queue on its own, so music goes on
 * when the interface is in the background, frozen or closed. The interface follows along
 * through [PlayerBridge], like the notification, the lock screen and Bluetooth devices do
 * through the media session.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
    private val equalizer = EqualizerProcessor()
    private lateinit var store: PlaybackStore
    private lateinit var player: ExoPlayer
    private lateinit var session: MediaSession

    override fun onCreate() {
        super.onCreate()
        store = PlaybackStore.get(this)
        player = createPlayer()
        player.addListener(PlayerListener())
        session = createSession()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this).build().apply {
                setSmallIcon(R.drawable.adi_ic_notification)
            },
        )

        equalizer.setSettings(store.equalizer)
        applyOptions(store.options)
        store.onEqualizerChange = equalizer::setSettings
        store.onOptionsChange = ::applyOptions
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession = session

    /** Swiping the app away keeps the music, but not a paused player. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady || player.mediaItemCount == 0 ||
            player.playbackState == Player.STATE_ENDED
        ) {
            pauseAllPlayersAndStopSelf()
        }
    }

    override fun onDestroy() {
        store.onEqualizerChange = null
        store.onOptionsChange = null
        saveQueue()
        session.release()
        player.release()
        super.onDestroy()
    }

    private fun createPlayer(): ExoPlayer {
        val renderersFactory = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean,
            ): AudioSink = DefaultAudioSink.Builder(context)
                .setAudioProcessors(arrayOf(equalizer))
                .build()
        }
        val extractorsFactory = DefaultExtractorsFactory()
            // Files without an index could not be seeked otherwise.
            .setConstantBitrateSeekingEnabled(true)
        // Opens files itself and leaves all other addresses to the streams.
        val dataSourceFactory = DefaultDataSource.Factory(
            this,
            StreamDataSource.Factory(DefaultHttpDataSource.Factory()) { streamResolver() },
        )
        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        return ExoPlayer.Builder(this, renderersFactory)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory, extractorsFactory))
            // Pauses for calls and other players, and lowers the volume for notifications.
            .setAudioAttributes(audioAttributes, true)
            // Pauses when headphones are unplugged or disconnected.
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .setMaxSeekToPreviousPositionMs(RESTART_THRESHOLD_MS)
            .build()
    }

    private fun createSession(): MediaSession {
        val builder = MediaSession.Builder(this, player).setCallback(SessionCallback())
        packageManager.getLaunchIntentForPackage(packageName)?.let { intent ->
            builder.setSessionActivity(
                PendingIntent.getActivity(
                    this,
                    0,
                    intent,
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                ),
            )
        }

        return builder.build()
    }

    private fun applyOptions(options: PlaybackOptions) {
        player.repeatMode = when (options.repeat) {
            "one" -> Player.REPEAT_MODE_ONE
            "all" -> Player.REPEAT_MODE_ALL
            else -> Player.REPEAT_MODE_OFF
        }
        player.pauseAtEndOfMediaItems = options.pauseAtEnd
        player.playbackParameters = PlaybackParameters(options.speed, options.pitch)
        player.volume = options.volume
    }

    private fun saveQueue() {
        if (player.mediaItemCount == 0) {
            return
        }

        store.saveQueue(
            SavedQueue(
                List(player.mediaItemCount) { QueueItem.from(player.getMediaItemAt(it)) },
                player.currentMediaItemIndex,
                player.currentPosition,
            ),
        )
    }

    private inner class PlayerListener : Player.Listener {
        private var failuresInARow = 0

        override fun onEvents(player: Player, events: Player.Events) {
            if (events.containsAny(
                    Player.EVENT_TIMELINE_CHANGED,
                    Player.EVENT_MEDIA_ITEM_TRANSITION,
                    Player.EVENT_PLAY_WHEN_READY_CHANGED,
                    Player.EVENT_POSITION_DISCONTINUITY,
                )
            ) {
                saveQueue()
            }
        }

        /** Whether it was the listener, a call or unplugged headphones is not visible otherwise. */
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            Log.i(TAG, "${if (playWhenReady) "Plays" else "Pauses"} for reason $reason")
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) {
                failuresInARow = 0
            }
        }

        /** A missing file must not silence the rest of the queue. */
        override fun onPlayerError(error: PlaybackException) {
            session.broadcastCustomCommand(
                SessionCommand(COMMAND_PLAYBACK_ERROR, Bundle.EMPTY),
                Bundle().apply {
                    putString(ERROR_TITLE, player.currentMediaItem?.mediaMetadata?.title?.toString())
                    putString(ERROR_REASON, getErrorReason(error))
                },
            )

            failuresInARow += 1
            if (failuresInARow < MAX_FAILURES && player.hasNextMediaItem() && player.playWhenReady) {
                player.seekToNextMediaItem()
                player.prepare()
            } else {
                player.pause()
            }
        }
    }

    private inner class SessionCallback : MediaSession.Callback {
        /** Other apps may control the playback, but not choose what is played. */
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): MediaSession.ConnectionResult {
            if (controller.packageName == packageName) {
                return super.onConnect(session, controller)
            }

            val commands = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
                .remove(Player.COMMAND_SET_MEDIA_ITEM)
                .remove(Player.COMMAND_CHANGE_MEDIA_ITEMS)
                .build()

            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailablePlayerCommands(commands)
                .build()
        }

        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: List<MediaItem>,
        ): ListenableFuture<List<MediaItem>> =
            if (controller.packageName == packageName) {
                Futures.immediateFuture(mediaItems.map(::withAddress))
            } else {
                Futures.immediateFailedFuture(UnsupportedOperationException())
            }

        /** A media button was pressed while the app was closed. */
        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val queue = store.readQueue()
                ?: return Futures.immediateFailedFuture(UnsupportedOperationException())

            return Futures.immediateFuture(
                MediaSession.MediaItemsWithStartPosition(
                    queue.items.map { withAddress(it.toMediaItem()) },
                    queue.index,
                    queue.positionMs,
                ),
            )
        }

        private fun withAddress(item: MediaItem): MediaItem =
            item.buildUpon().setUri(item.requestMetadata.mediaUri).build()
    }

    companion object {
        const val COMMAND_PLAYBACK_ERROR = "me.adidotzip.music.PLAYBACK_ERROR"
        const val ERROR_TITLE = "title"
        const val ERROR_REASON = "reason"

        private const val TAG = "AdiPlayback"

        /** Tests have no Rust library to ask. */
        @VisibleForTesting
        internal var streamResolver: () -> StreamResolver = { RustStreamResolver }

        /** The same as `RESTART_THRESHOLD_SECONDS` in `player.svelte.ts`. */
        private const val RESTART_THRESHOLD_MS = 3_000L
        private const val MAX_FAILURES = 3

        /** One of `FileLoadFailReason` in `src/lib/library/file-resolver.ts`. */
        internal fun getErrorReason(error: PlaybackException): String {
            val causes = generateSequence(error.cause) { it.cause }

            return when {
                error.errorCode == PlaybackException.ERROR_CODE_IO_NO_PERMISSION ||
                    causes.any { it is SecurityException } -> "permission-denied"
                error.errorCode == PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND -> "not-found"
                else -> "error"
            }
        }
    }
}
