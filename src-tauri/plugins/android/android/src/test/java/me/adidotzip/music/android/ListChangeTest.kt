package me.adidotzip.music.android

import org.junit.Assert.assertEquals
import org.junit.Test

class ListChangeTest {
    @Test
    fun `finds the smallest replacement`() {
        assertEquals(ListChange(3, 0, 0), findChange(listOf(1, 2, 3), listOf(1, 2, 3)))
        assertEquals(ListChange(2, 0, 2), findChange(listOf(1, 2), listOf(1, 2, 3, 4)))
        assertEquals(ListChange(1, 1, 0), findChange(listOf(1, 2, 3), listOf(1, 3)))
        assertEquals(ListChange(1, 1, 2), findChange(listOf(1, 2, 3), listOf(1, 8, 9, 3)))
        assertEquals(ListChange(0, 0, 2), findChange(emptyList(), listOf(1, 2)))
    }

    @Test
    fun `turns one list into the other`() {
        val lists = listOf(listOf(), listOf(1), listOf(1, 1), listOf(1, 2, 1), listOf(2, 1, 2, 1), listOf(3, 1))
        for (from in lists) {
            for (to in lists) {
                val (start, removed, added) = findChange(from, to)
                val result = from.take(start) + to.subList(start, start + added) + from.drop(start + removed)
                assertEquals("$from to $to", to, result)
            }
        }
    }
}
