package io.github.ingoau.errata

import android.annotation.TargetApi
import android.app.Activity
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Build
import android.view.PixelCopy
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.TimeZone

private const val MAX_LINES = 1000

/** Everything about the app and the device that goes along with a note, as the server wants it. */
internal fun capture(
    context: Context,
    createdAt: Long,
    screen: String?,
    data: String?,
    logs: List<LogEntry>,
): JSONObject {
    val lines = JSONArray()
    for (line in logs) lines.put(logLine(line.time, line.level, line.message, "app"))
    for (line in readLogcat()) lines.put(logLine(line.time, line.level, line.message, "sdk"))
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    return JSONObject()
        .put("createdAt", createdAt)
        .put("data", data?.let { JSONObject(it) })
        .put("logs", lines)
        .put(
            "context",
            JSONObject()
                .put("appVersion", "${info.versionName} (${versionCode(info)})")
                .put("commit", Errata.commit ?: builtInCommit())
                .put("screen", screen)
                .put("device", deviceInfo(context)),
        )
}

private fun logLine(time: Long, level: String, message: String, source: String) = JSONObject()
    .put("time", time).put("level", level).put("message", message).put("source", source)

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

/** The end of this app's own log, including from before a crash. Other apps' lines stay hidden. */
private fun readLogcat(): List<LogEntry> = runCatching {
    ProcessBuilder("logcat", "-d", "-v", "epoch", "-t", "$MAX_LINES")
        .redirectErrorStream(true).start()
        .inputStream.bufferedReader().useLines { it.mapNotNull(::parseLogcat).toList() }
}.getOrDefault(emptyList())

private val logcatLine = Regex("""^\s*(\d+)\.(\d{3})\s+\d+\s+\d+\s+([VDIWEF])\s(.*?)\s*: (.*)$""")

internal fun parseLogcat(line: String): LogEntry? {
    val (seconds, millis, level, tag, message) =
        logcatLine.find(line)?.destructured ?: return null
    return LogEntry(
        "$seconds$millis".toLong(),
        when (level) {
            "V", "D" -> "debug"
            "I" -> "info"
            "W" -> "warn"
            else -> "error"
        },
        "$tag: $message",
    )
}

/**
 * Copies what the app is showing. From Android 14 on that includes its dialogs, sheets and menus,
 * which are windows of their own. Calls back on the main thread, with null if it did not work.
 */
internal fun takeScreenshot(activity: Activity, done: (Bitmap?) -> Unit) {
    val base = activity.window.peekDecorView()
    if (base == null || base.width == 0 || base.height == 0) return done(null)
    val picture = Bitmap.createBitmap(base.width, base.height, Bitmap.Config.ARGB_8888)
    if (Build.VERSION.SDK_INT >= 34) {
        val views = WindowInspector.getGlobalWindowViews().filter {
            it.isShown && it.windowVisibility == View.VISIBLE && it.width > 0 && it.height > 0
        }
        copyWindows(base, views, Canvas(picture), false) { copied ->
            done(picture.takeIf { copied })
        }
        return
    }
    try {
        PixelCopy.request(activity.window, picture, { result ->
            done(picture.takeIf { result == PixelCopy.SUCCESS })
        }, Errata.main)
    } catch (_: IllegalArgumentException) {
        done(null) // The window has nothing to copy, for example because it is just closing.
    }
}

/** Draws the windows on top of each other, from the back to the front. */
@TargetApi(34)
private fun copyWindows(
    base: View,
    views: List<View>,
    canvas: Canvas,
    copied: Boolean,
    done: (Boolean) -> Unit,
) {
    val view = views.firstOrNull() ?: return done(copied)
    fun next(success: Boolean) = copyWindows(base, views.drop(1), canvas, copied || success, done)
    try {
        val request = PixelCopy.Request.Builder.ofWindow(view).build()
        PixelCopy.request(request, base.context.mainExecutor) { result ->
            val success = result.status == PixelCopy.SUCCESS
            if (success) canvas.drawWindow(result.bitmap, view, base)
            next(success)
        }
    } catch (_: IllegalArgumentException) {
        next(false)
    }
}

private fun Canvas.drawWindow(content: Bitmap, view: View, base: View) {
    val params = view.layoutParams as? WindowManager.LayoutParams
    if (params != null && params.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND != 0) {
        drawColor(Color.argb((params.dimAmount * 255).toInt(), 0, 0, 0))
    }
    val origin = IntArray(2).also(base::getLocationOnScreen)
    val place = IntArray(2).also(view::getLocationOnScreen)
    // The copy also has the window's shadow, on all sides of the view.
    val left = place[0] - origin[0] - (content.width - view.width) / 2
    val top = place[1] - origin[1] - (content.height - view.height) / 2
    drawBitmap(content, left.toFloat(), top.toFloat(), null)
}
