package me.adidotzip.music.android

import android.content.Context
import javax.crypto.KeyGenerator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

/** The Keystore only exists on devices, so the key comes from the computer here. */
@RunWith(RobolectricTestRunner::class)
class SecretStoreTest {
    private val context: Context = RuntimeEnvironment.getApplication()

    private fun createKey() = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()

    @Test
    fun `keeps secrets encrypted across restarts`() {
        val key = createKey()
        SecretStore(context) { key }.write("name", "sl_sk_secret")

        assertEquals("sl_sk_secret", SecretStore(context) { key }.read("name"))
        val files = context.getSharedPreferences("secrets", Context.MODE_PRIVATE).all
        assertFalse(files.toString().contains("sl_sk_secret"))
    }

    @Test
    fun `forgets deleted secrets`() {
        val key = createKey()
        val store = SecretStore(context) { key }
        store.write("name", "secret")
        store.delete("name")

        assertNull(store.read("name"))
    }

    @Test
    fun `has no secret when its key is gone or the file is damaged`() {
        SecretStore(context) { createKey() }.write("name", "secret")
        assertNull(SecretStore(context) { createKey() }.read("name"))

        context.getSharedPreferences("secrets", Context.MODE_PRIVATE).edit().putString("name", "?").commit()
        assertNull(SecretStore(context) { createKey() }.read("name"))
    }
}
