package me.adidotzip.music.android

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin

/** What `createEqualizerSettings` in `src/lib/audio/equalizer-chain.ts` calculates. */
class EqualizerSettings(val preamp: Double, val bands: List<EqualizerBand>)

class EqualizerBand(val frequency: Double, val q: Double, val gain: Double)

/**
 * The equalizer chain of the app for interleaved samples: a preamp and one peaking filter per
 * band, with the formulas of the Web Audio API, so that a preset sounds the same everywhere.
 * It works on the samples themselves and does not depend on the audio effects of the device,
 * which differ between manufacturers and can be missing.
 *
 * Not thread safe, except for [setSettings].
 */
class EqualizerFilter(private val sampleRate: Int, private val channelCount: Int) {
    @Volatile
    private var target: EqualizerSettings? = null

    private var bands: Array<PeakingFilter> = emptyArray()
    private var preamp = 1.0

    /** How much of the way to the target is left after one block. */
    private val smoothing = exp(-BLOCK_FRAMES / (sampleRate * SMOOTHING_SECONDS))

    /** Whether [process] currently leaves samples as they are. */
    val isBypassed: Boolean
        get() = target == null && bands.isEmpty()

    fun setSettings(settings: EqualizerSettings?) {
        target = settings
    }

    /** Jumps to the settings, for when nothing is audible that could click. */
    fun reset() {
        val settings = target
        preamp = settings?.preamp ?: 1.0
        bands = settings?.let(::createBands) ?: emptyArray()
        bands.forEachIndexed { index, band -> band.setGain(settings!!.bands[index].gain) }
    }

    fun process(samples: FloatArray, frameCount: Int) {
        var frame = 0
        while (frame < frameCount) {
            val oldPreamp = preamp
            val isSettled = approachTarget()
            val blockEnd = if (isSettled) frameCount else minOf(frame + BLOCK_FRAMES, frameCount)
            if (bands.isNotEmpty()) {
                amplify(samples, frame, blockEnd, oldPreamp)
                for (band in bands) {
                    if (band.isAudible) {
                        band.process(samples, frame * channelCount, blockEnd * channelCount)
                    }
                }
            }
            frame = blockEnd
        }
    }

    /** Goes evenly from the old gain to the new one. */
    private fun amplify(samples: FloatArray, startFrame: Int, endFrame: Int, oldPreamp: Double) {
        val step = (preamp - oldPreamp) / (endFrame - startFrame)
        var gain = oldPreamp
        var index = startFrame * channelCount
        for (frame in startFrame until endFrame) {
            gain += step
            for (channel in 0 until channelCount) {
                samples[index] = (samples[index] * gain).toFloat()
                index += 1
            }
        }
    }

    /**
     * Settings are changed in small steps, a jump would be heard as a click. Returns whether
     * nothing is left to change.
     */
    private fun approachTarget(): Boolean {
        val settings = target
        if (settings == null && bands.isEmpty()) {
            return true
        }
        if (settings != null && !hasBandsOf(settings)) {
            bands = createBands(settings)
        }

        val targetPreamp = settings?.preamp ?: 1.0
        var isSettled = preamp == targetPreamp
        preamp = approach(preamp, targetPreamp)
        for ((index, band) in bands.withIndex()) {
            val gain = approach(band.gain, settings?.bands?.get(index)?.gain ?: 0.0)
            if (gain != band.gain) {
                band.setGain(gain)
                isSettled = false
            }
        }
        if (settings == null && isSettled) {
            bands = emptyArray()
        }

        return isSettled
    }

    private fun approach(value: Double, target: Double): Double {
        val next = target + (value - target) * smoothing

        return if (abs(next - target) < PRECISION) target else next
    }

    private fun hasBandsOf(settings: EqualizerSettings): Boolean =
        bands.size == settings.bands.size &&
            bands.indices.all { bands[it].isFor(settings.bands[it]) }

    private fun createBands(settings: EqualizerSettings): Array<PeakingFilter> =
        Array(settings.bands.size) { PeakingFilter(settings.bands[it], sampleRate, channelCount) }

    private companion object {
        /** While gains change, they do so once per block. */
        const val BLOCK_FRAMES = 16
        const val SMOOTHING_SECONDS = 0.015
        const val PRECISION = 1e-4
    }
}

private class PeakingFilter(
    private val band: EqualizerBand,
    sampleRate: Int,
    private val channelCount: Int,
) {
    /** Frequencies above what the audio can contain have no effect in a browser either. */
    private val isInRange = band.frequency < sampleRate / 2.0
    private val omega = 2 * PI * band.frequency / sampleRate
    private val alpha = sin(omega) / (2 * band.q)
    private val cosine = cos(omega)

    private var b0 = 1.0
    private var b1 = 0.0
    private var b2 = 0.0
    private var a1 = 0.0
    private var a2 = 0.0

    /** Two values per channel (transposed direct form II). */
    private val state = DoubleArray(channelCount * 2)

    var gain = 0.0
        private set

    val isAudible: Boolean
        get() = isInRange && gain != 0.0

    fun isFor(other: EqualizerBand): Boolean =
        band.frequency == other.frequency && band.q == other.q

    fun setGain(decibels: Double) {
        gain = decibels
        if (decibels == 0.0) {
            state.fill(0.0)
            return
        }

        val amplitude = 10.0.pow(decibels / 40)
        val a0 = 1 + alpha / amplitude
        b0 = (1 + alpha * amplitude) / a0
        b1 = -2 * cosine / a0
        b2 = (1 - alpha * amplitude) / a0
        a1 = b1
        a2 = (1 - alpha / amplitude) / a0
    }

    fun process(samples: FloatArray, start: Int, end: Int) {
        for (channel in 0 until channelCount) {
            var z1 = state[channel * 2]
            var z2 = state[channel * 2 + 1]
            var index = start + channel
            while (index < end) {
                val input = samples[index].toDouble()
                val output = b0 * input + z1
                z1 = b1 * input - a1 * output + z2
                z2 = b2 * input - a2 * output
                samples[index] = output.toFloat()
                index += channelCount
            }
            // Values this small make some processors a hundred times slower.
            state[channel * 2] = if (abs(z1) < DENORMAL) 0.0 else z1
            state[channel * 2 + 1] = if (abs(z2) < DENORMAL) 0.0 else z2
        }
    }

    private companion object {
        const val DENORMAL = 1e-20
    }
}
