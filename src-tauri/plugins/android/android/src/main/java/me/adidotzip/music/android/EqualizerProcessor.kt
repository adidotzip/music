package me.adidotzip.music.android

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.roundToInt

/**
 * Applies the equalizer within the player. It belongs to the audio output rather than to a
 * song, so it stays in place when songs or audio devices change.
 */
@OptIn(UnstableApi::class)
class EqualizerProcessor : BaseAudioProcessor() {
    @Volatile
    private var filter: EqualizerFilter? = null

    @Volatile
    private var settings: EqualizerSettings? = null

    private var samples = FloatArray(0)

    fun setSettings(settings: EqualizerSettings?) {
        this.settings = settings
        filter?.setSettings(settings)
    }

    /** Active even while the equalizer is off, turning it on would interrupt the sound otherwise. */
    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT &&
            inputAudioFormat.encoding != C.ENCODING_PCM_FLOAT
        ) {
            throw AudioProcessor.UnhandledAudioFormatException(inputAudioFormat)
        }

        return inputAudioFormat
    }

    override fun onFlush() {
        val next = EqualizerFilter(inputAudioFormat.sampleRate, inputAudioFormat.channelCount)
        filter = next
        next.setSettings(settings)
        next.reset()
    }

    override fun onReset() {
        filter = null
        samples = FloatArray(0)
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val size = inputBuffer.remaining()
        if (size == 0) {
            return
        }

        val output = replaceOutputBuffer(size)
        val filter = filter
        if (filter == null || filter.isBypassed) {
            output.put(inputBuffer)
        } else if (inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT) {
            process(filter, size / Float.SIZE_BYTES, { inputBuffer.getFloat() }, output::putFloat)
        } else {
            process(
                filter,
                size / Short.SIZE_BYTES,
                { inputBuffer.getShort() / SHORT_SCALE },
                { sample ->
                    val scaled = (sample * SHORT_SCALE).roundToInt()
                    output.putShort(scaled.coerceIn(-32_768, 32_767).toShort())
                },
            )
        }
        output.flip()
    }

    private inline fun process(
        filter: EqualizerFilter,
        count: Int,
        read: () -> Float,
        write: (Float) -> Unit,
    ) {
        if (samples.size < count) {
            samples = FloatArray(count)
        }
        val samples = samples
        for (index in 0 until count) {
            samples[index] = read()
        }
        filter.process(samples, count / inputAudioFormat.channelCount)
        for (index in 0 until count) {
            write(samples[index])
        }
    }

    private companion object {
        const val SHORT_SCALE = 32_768f
    }
}
