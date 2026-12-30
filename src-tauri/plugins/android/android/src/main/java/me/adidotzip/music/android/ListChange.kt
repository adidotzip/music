package me.adidotzip.music.android

/** From [start] on, [removed] elements make room for [added] new ones. */
data class ListChange(val start: Int, val removed: Int, val added: Int)

/** The smallest single replacement that turns one list into the other. */
fun <T> findChange(from: List<T>, to: List<T>): ListChange {
    val limit = minOf(from.size, to.size)
    var start = 0
    while (start < limit && from[start] == to[start]) {
        start += 1
    }
    var end = 0
    while (end < limit - start && from[from.size - 1 - end] == to[to.size - 1 - end]) {
        end += 1
    }

    return ListChange(start, from.size - start - end, to.size - start - end)
}
