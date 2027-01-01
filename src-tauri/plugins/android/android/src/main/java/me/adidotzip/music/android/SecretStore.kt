package me.adidotzip.music.android

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.InvokeArg
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class SecretArgs {
    lateinit var name: String

    /** Missing to delete the secret. */
    var value: String? = null
}

/**
 * Stores secrets encrypted with a key that never leaves the Android Keystore. The page has no
 * permission for the commands behind it, only Rust calls them.
 */
class SecretStore(context: Context, private val getKey: () -> SecretKey = ::getKeystoreKey) {
    private val preferences = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    /** Returns nothing if the key is gone, for example after the device was restored. */
    fun read(name: String): String? {
        val stored = preferences.getString(name, null) ?: return null

        return try {
            val (iv, encrypted) = stored.split(SEPARATOR, limit = 2).map { Base64.decode(it, Base64.NO_WRAP) }
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getKey(), GCMParameterSpec(TAG_BITS, iv))
            cipher.updateAAD(name.toByteArray())
            String(cipher.doFinal(encrypted))
        } catch (_: GeneralSecurityException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        } catch (_: IndexOutOfBoundsException) {
            null
        }
    }

    fun write(name: String, value: String) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getKey())
        cipher.updateAAD(name.toByteArray())
        val parts = listOf(cipher.iv, cipher.doFinal(value.toByteArray()))
        val stored = parts.joinToString(SEPARATOR) { Base64.encodeToString(it, Base64.NO_WRAP) }
        check(preferences.edit().putString(name, stored).commit()) { "The secret could not be stored." }
    }

    fun delete(name: String) {
        check(preferences.edit().remove(name).commit()) { "The secret could not be deleted." }
    }

    private companion object {
        const val FILE = "secrets"
        const val SEPARATOR = ":"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val TAG_BITS = 128
    }
}

private const val KEYSTORE = "AndroidKeyStore"
private const val KEY_ALIAS = "adi-music-secrets"

private fun getKeystoreKey(): SecretKey {
    val keystore = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    (keystore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }

    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
        init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        generateKey()
    }
}
