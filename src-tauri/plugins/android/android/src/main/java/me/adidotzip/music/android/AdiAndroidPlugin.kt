package me.adidotzip.music.android

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.res.Configuration
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors

@InvokeArg
class PlaybackOptionsArgs {
    var repeat: String = "none"
    var pauseAtEnd: Boolean = false
    var speed: Float = 1f
    var pitch: Float = 1f
    var volume: Float = 1f
}

@InvokeArg
class EqualizerBandArgs {
    var frequency: Double = 0.0
    var q: Double = 1.0
    var gain: Double = 0.0
}

@InvokeArg
class SetEqualizerArgs {
    /** Without bands, the equalizer is off. */
    var bands: List<EqualizerBandArgs>? = null
    var preamp: Double = 1.0
}

/** Entry point for the commands listed in `build.rs`, which are called on the main thread. */
@TauriPlugin
class AdiAndroidPlugin(private val activity: Activity) : Plugin(activity) {
    private val player = PlayerBridge(activity.applicationContext)
    private val library = LibraryAccess(activity.applicationContext)
    private val downloads = SongDownloads(activity.applicationContext)
    private val system = SystemInterface()
    private val lyricsPage = LyricsPage { system.activity }
    private val secrets by lazy { SecretStore(activity.applicationContext) }
    private val secretsWorker = Executors.newSingleThreadExecutor()

    override fun load(webView: WebView) = system.attach(webView)

    override fun onWebViewHistoryChanged(webView: WebView) = system.onHistoryChanged(webView)

    override fun onConfigurationChanged(newConfig: Configuration) = system.applyTextSize(newConfig)

    override fun onDestroy(activity: AppCompatActivity) {
        if (activity === system.activity) {
            lyricsPage.close()
            system.detach(activity)
            player.disconnect()
        }
    }

    @Command
    fun connectPlayer(invoke: Invoke) = player.connect(invoke)

    @Command
    fun playItem(invoke: Invoke) = player.playItem(invoke)

    @Command
    fun syncQueue(invoke: Invoke) = player.syncQueue(invoke)

    @Command
    fun play(invoke: Invoke) = player.play(invoke)

    @Command
    fun pause(invoke: Invoke) = player.pause(invoke)

    @Command
    fun seek(invoke: Invoke) = player.seek(invoke)

    @Command
    fun stop(invoke: Invoke) = player.stop(invoke)

    @Command
    fun setPlaybackOptions(invoke: Invoke) {
        val args = invoke.parseArgs(PlaybackOptionsArgs::class.java)
        PlaybackStore.get(activity).options =
            PlaybackOptions(args.repeat, args.pauseAtEnd, args.speed, args.pitch, args.volume)
        invoke.resolve()
    }

    @Command
    fun setEqualizer(invoke: Invoke) {
        val args = invoke.parseArgs(SetEqualizerArgs::class.java)
        PlaybackStore.get(activity).equalizer = args.bands?.let { bands ->
            EqualizerSettings(args.preamp, bands.map { EqualizerBand(it.frequency, it.q, it.gain) })
        }
        invoke.resolve()
    }

    @Command
    fun pickDirectory(invoke: Invoke) =
        pick(invoke, library.createDirectoryIntent(invoke), "directoryPicked")

    @Command
    fun pickFiles(invoke: Invoke) = pick(invoke, library.createFilesIntent(), "filesPicked")

    private fun pick(invoke: Invoke, intent: Intent, callback: String) {
        try {
            startActivityForResult(invoke, intent, callback)
        } catch (error: ActivityNotFoundException) {
            invoke.reject("This device has no file picker", "no-picker", error)
        }
    }

    @ActivityCallback
    fun directoryPicked(invoke: Invoke, result: ActivityResult) =
        library.directoryPicked(invoke, result)

    @ActivityCallback
    fun filesPicked(invoke: Invoke, result: ActivityResult) = library.filesPicked(invoke, result)

    @Command
    fun listAudioFiles(invoke: Invoke) = library.listAudioFiles(invoke)

    @Command
    fun releaseAccess(invoke: Invoke) = library.releaseAccess(invoke)

    @Command
    fun downloadSong(invoke: Invoke) = downloads.downloadSong(invoke)

    @Command
    fun deleteDownloads(invoke: Invoke) = downloads.deleteDownloads(invoke)

    /** Not listed as a command, only the Rust side calls it. */
    @Command
    fun openFile(invoke: Invoke) = library.openFile(invoke)

    /** Not listed as a command, only the Rust side calls it. */
    @Command
    fun readBasicTags(invoke: Invoke) = library.readBasicTags(invoke)

    /** Not listed as a command either, the page must not read secrets. */
    @Command
    fun readSecret(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        useSecrets(invoke) { JSObject().apply { put("value", read(args.name)) } }
    }

    @Command
    fun writeSecret(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        useSecrets(invoke) {
            args.value?.let { write(args.name, it) } ?: delete(args.name)
            JSObject()
        }
    }

    /** The Keystore is too slow for the main thread. */
    private fun useSecrets(invoke: Invoke, action: SecretStore.() -> JSObject) = secretsWorker.execute {
        try {
            invoke.resolve(secrets.action())
        } catch (error: Exception) {
            invoke.reject("The Android Keystore is not available: ${error.javaClass.simpleName}")
        }
    }

    /** Not listed as a command, only the Rust side calls it. */
    @Command
    fun runInLyricsPage(invoke: Invoke) = lyricsPage.run(invoke)

    @Command
    fun showLyricsPage(invoke: Invoke) = lyricsPage.show(invoke)

    @Command
    fun closeLyricsPage(invoke: Invoke) {
        lyricsPage.close()
        invoke.resolve()
    }

    @Command
    fun watchInsets(invoke: Invoke) = system.watchInsets(invoke)

    @Command
    fun setBackHandler(invoke: Invoke) = system.setBackHandler(invoke)
}
