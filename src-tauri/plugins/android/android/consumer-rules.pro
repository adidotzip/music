# Tauri creates the plugin and calls its commands by name, their arguments are filled by Jackson.
-keep class me.adidotzip.music.android.AdiAndroidPlugin { *; }
-keep @app.tauri.annotation.InvokeArg class me.adidotzip.music.android.** { *; }

# Rust implements this method and is found by its name.
-keep class me.adidotzip.music.android.RustStreamResolver { native <methods>; }
