package io.github.ingoau.errata

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.os.Build
import org.json.JSONObject
import java.util.Locale
import java.util.TimeZone

/** Everything about the app and the device that goes along with a note, as the server wants it. */
internal fun capture(
    context: Context,
    createdAt: Long,
    screen: String?,
): JSONObject {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    return JSONObject()
        .put("createdAt", createdAt)
        .put(
            "context",
            JSONObject()
                .put("appVersion", "${info.versionName} (${versionCode(info)})")
                .put("commit", Errata.commit ?: builtInCommit())
                .put("screen", screen)
                .put("device", deviceInfo(context)),
        )
}

@Suppress("DEPRECATION")
private fun versionCode(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

/** The Android Gradle Plugin notes the commit in release builds. */
private fun builtInCommit(): String? = runCatching {
    Errata::class.java.classLoader!!
        .getResourceAsStream("META-INF/version-control-info.textproto")!!
        .bufferedReader().use { it.readText() }
        .let { Regex("revision: \"([0-9a-f]+)\"").find(it)?.groupValues?.get(1) }
}.getOrNull()

private fun deviceInfo(context: Context): JSONObject {
    val metrics = context.resources.displayMetrics
    val debuggable = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    return JSONObject()
        .put("Device", "${Build.MANUFACTURER.replaceFirstChar(Char::uppercase)} ${Build.MODEL}")
        .put("Android", "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
        .put("Display", "${metrics.widthPixels} × ${metrics.heightPixels} at ${metrics.densityDpi} dpi")
        .put("App", "${context.packageName}, ${if (debuggable) "debug" else "release"} build")
        .put("Language", Locale.getDefault().toLanguageTag())
        .put("Time zone", TimeZone.getDefault().id)
}
