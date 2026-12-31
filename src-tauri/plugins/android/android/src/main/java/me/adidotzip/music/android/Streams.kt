package me.adidotzip.music.android

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import java.io.File

/**
 * Loads streamed songs for the player and for downloads. What was played recently is kept in
 * the cache of the app, so repeating a song, seeking in it or downloading it needs no network.
 */
@OptIn(UnstableApi::class)
object Streams {
    private const val CACHE_BYTES = 256 * 1024 * 1024L

    /** There can only be one for a folder. */
    private var cache: Cache? = null
    private var sources: DataSource.Factory? = null

    /** Reads the index of the cache when it is first used, so not on the main thread. */
    fun createDataSource(context: Context): DataSource = getSources(context.applicationContext).createDataSource()

    @Synchronized
    private fun getSources(context: Context): DataSource.Factory = sources ?: CacheDataSource.Factory()
        .setCache(cache ?: openCache(context).also { cache = it })
        .setUpstreamDataSourceFactory(
            StreamDataSource.Factory(DefaultHttpDataSource.Factory()) { PlaybackService.streamResolver() },
        )
        // A full storage must not stop the music.
        .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
        .also { sources = it }

    private fun openCache(context: Context): Cache {
        val cache = SimpleCache(
            File(context.cacheDir, "streams"),
            LeastRecentlyUsedCacheEvictor(CACHE_BYTES),
            StandaloneDatabaseProvider(context),
        )
        // The rest of a song could come from another client, whose file is not the same.
        for (key in cache.keys.toList()) {
            val length = ContentMetadata.getContentLength(cache.getContentMetadata(key))
            if (length == C.LENGTH_UNSET.toLong() || !cache.isCached(key, 0, length)) {
                cache.removeResource(key)
            }
        }

        return cache
    }
}
