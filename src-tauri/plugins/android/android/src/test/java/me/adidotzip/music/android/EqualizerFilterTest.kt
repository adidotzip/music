package me.adidotzip.music.android

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.sin
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val SAMPLE_RATE = 48_000

class EqualizerFilterTest {
    private val frequencies =
        listOf(32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16_000.0)
    private val rock = listOf(4.0, 3.0, 1.0, 0.0, -1.0, 0.0, 1.0, 3.0, 4.0, 4.0)

    private fun createSettings(gains: List<Double>, preamp: Double = 1.0) = EqualizerSettings(
        preamp,
        frequencies.zip(gains) { frequency, gain -> EqualizerBand(frequency, 1.41, gain) },
    )

    private fun createFilter(settings: EqualizerSettings?, channels: Int = 1) =
        EqualizerFilter(SAMPLE_RATE, channels).apply {
            setSettings(settings)
            reset()
        }

    private fun sine(frequency: Double, count: Int = SAMPLE_RATE) =
        FloatArray(count) { (0.25 * sin(2 * PI * frequency * it / SAMPLE_RATE)).toFloat() }

    private fun rms(samples: FloatArray, from: Int): Double =
        (from until samples.size).sumOf { samples[it].toDouble().pow(2) }
            .let { (it / (samples.size - from)).pow(0.5) }

    private fun measureGain(settings: EqualizerSettings, frequency: Double): Double {
        val samples = sine(frequency)
        val before = rms(samples, SAMPLE_RATE / 2)
        createFilter(settings).process(samples, samples.size)

        return 20 * log10(rms(samples, SAMPLE_RATE / 2) / before)
    }

    /** What the specification of the Web Audio API demands of a peaking filter. */
    private fun expectedGain(settings: EqualizerSettings, frequency: Double): Double {
        val w = 2 * PI * frequency / SAMPLE_RATE

        return 20 * log10(settings.preamp) + settings.bands.sumOf { band ->
            val amplitude = 10.0.pow(band.gain / 40)
            val center = 2 * PI * band.frequency / SAMPLE_RATE
            val alpha = sin(center) / (2 * band.q)
            val magnitude = { c0: Double, c1: Double, c2: Double ->
                hypot(c0 + c1 * cos(w) + c2 * cos(2 * w), c1 * sin(w) + c2 * sin(2 * w))
            }
            val middle = -2 * cos(center)

            20 * log10(
                magnitude(1 + alpha * amplitude, middle, 1 - alpha * amplitude) /
                    magnitude(1 + alpha / amplitude, middle, 1 - alpha / amplitude),
            )
        }
    }

    @Test
    fun `sounds like the equalizer of a browser`() {
        val settings = createSettings(rock, preamp = 0.6)
        for (frequency in listOf(40.0, 100.0, 440.0, 1000.0, 5000.0, 12_000.0)) {
            assertEquals(
                "at $frequency Hz",
                expectedGain(settings, frequency),
                measureGain(settings, frequency),
                0.05,
            )
        }
    }

    @Test
    fun `leaves samples alone while it is off`() {
        val samples = sine(440.0, 1000)
        val filter = createFilter(null)
        assertTrue(filter.isBypassed)

        filter.process(samples, samples.size)

        assertArrayEquals(sine(440.0, 1000), samples, 0f)
    }

    @Test
    fun `keeps channels apart`() {
        val settings = createSettings(rock)
        val left = sine(440.0, 4000)
        val stereo = FloatArray(8000) { if (it % 2 == 0) left[it / 2] else 0f }

        createFilter(settings, channels = 2).process(stereo, 4000)
        createFilter(settings).process(left, 4000)

        assertArrayEquals(left, FloatArray(4000) { stereo[it * 2] }, 0f)
        assertTrue((0 until 4000).all { stereo[it * 2 + 1] == 0f })
    }

    @Test
    fun `gives the same result for buffers of any size`() {
        val settings = createSettings(rock)
        val whole = sine(440.0, 6400)
        val parts = whole.copyOf()

        createFilter(settings).process(whole, whole.size)
        val filter = createFilter(settings)
        for (start in parts.indices step 640) {
            val part = parts.copyOfRange(start, start + 640)
            filter.process(part, part.size)
            part.copyInto(parts, start)
        }

        assertArrayEquals(whole, parts, 0f)
    }

    @Test
    fun `changes without clicks and ends in the bypass`() {
        val samples = sine(100.0, SAMPLE_RATE * 2)
        val largestStep = samples.toList().zipWithNext { a, b -> abs(a - b) }.max()
        val filter = createFilter(null)

        filter.setSettings(createSettings(List(10) { 6.0 }, preamp = 0.4))
        val first = samples.copyOfRange(0, SAMPLE_RATE)
        filter.process(first, first.size)
        assertFalse(filter.isBypassed)

        filter.setSettings(null)
        val second = samples.copyOfRange(SAMPLE_RATE, samples.size)
        filter.process(second, second.size)
        assertTrue(filter.isBypassed)

        val steps = (first + second).toList().zipWithNext { a, b -> abs(a - b) }
        assertTrue("${steps.max()} is a click", steps.max() < largestStep * 1.6)
    }

    @Test
    fun `ignores bands above what the audio can contain`() {
        val filter = EqualizerFilter(22_050, 1)
        filter.setSettings(createSettings(List(9) { 0.0 } + 12.0))
        filter.reset()
        val samples = sine(440.0, 1000)

        filter.process(samples, samples.size)

        assertArrayEquals(sine(440.0, 1000), samples, 0f)
    }
}
