package me.adidotzip.music.android

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the app alive while songs are downloaded, Android would freeze it soon after the
 * listener left. The work itself is done by [SongDownloads].
 */
class DownloadService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.adi_downloads), NotificationManager.IMPORTANCE_LOW),
        )
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(getString(R.string.adi_downloading))
            .setContentIntent(open)
            .setProgress(0, 0, true)
            .setOngoing(true)
            .build()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        try {
            ServiceCompat.startForeground(this, NOTIFICATION, notification, type)
        } catch (error: IllegalStateException) {
            Log.w(TAG, "Downloads only go on while the app is open", error)
            stopSelf()
        }

        return START_NOT_STICKY
    }

    /** Android allows this kind of work for some hours a day. */
    override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

    companion object {
        private const val TAG = "AdiDownloads"
        private const val CHANNEL = "downloads"
        private const val NOTIFICATION = 2001

        /** The next song of a playlist follows after a moment, and may not start this again. */
        private const val LINGER_MS = 10_000L

        private val handler = Handler(Looper.getMainLooper())
        private var active = 0

        fun begin(context: Context) = onMainThread {
            active += 1
            handler.removeCallbacksAndMessages(null)
            if (active == 1) {
                try {
                    ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java))
                } catch (error: IllegalStateException) {
                    // Not allowed in the background. The download goes on for as long as the app runs.
                    Log.w(TAG, "The download is not protected", error)
                }
            }
        }

        fun end(context: Context) = onMainThread {
            active -= 1
            if (active == 0) {
                handler.postDelayed({ context.stopService(Intent(context, DownloadService::class.java)) }, LINGER_MS)
            }
        }

        private fun onMainThread(action: () -> Unit) {
            // Not through the handler above, whose messages are removed.
            if (Looper.myLooper() == Looper.getMainLooper()) action() else Handler(Looper.getMainLooper()).post(action)
        }
    }
}
