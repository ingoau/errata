package io.github.ingoau.errata

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

internal class DraftFile(val id: String, val name: String, val type: String, val size: Long)

/**
 * The note being written. It lives on disk from the start, so that it survives the system closing
 * the app while you are off making a screen recording. Only use it on [Errata.disk].
 */
internal class Draft(private val context: Context) {
    private val dir = File(errataDir(context), "draft")
    private val captureFile = File(dir, "capture.json")
    private val textFile = File(dir, "text.json")
    private val screenshotFile = File(dir, SCREENSHOT)

    /** Starts a note, or gives the one that was left unfinished a fresh screenshot and logs. */
    fun begin(capture: JSONObject, screenshot: Bitmap?) {
        dir.mkdirs()
        screenshotFile.delete()
        if (screenshot != null) {
            @Suppress("DEPRECATION")
            val format =
                if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY
                else Bitmap.CompressFormat.WEBP
            screenshotFile.outputStream().use { screenshot.compress(format, 90, it) }
        }
        captureFile.writeSafely(capture.toString())
    }

    val capture: JSONObject?
        get() = runCatching { JSONObject(captureFile.readText()) }.getOrNull()

    val screenshot: File?
        get() = screenshotFile.takeIf { it.exists() }

    private val text: JSONObject
        get() = runCatching { JSONObject(textFile.readText()) }.getOrElse { JSONObject() }

    val kind: String get() = text.optString("kind", "bug")
    val body: String get() = text.optString("body")

    val files: List<DraftFile>
        get() = text.optJSONArray("files").objects().map {
            val id = it.getString("id")
            DraftFile(id, it.getString("name"), it.getString("type"), File(dir, id).length())
        }

    fun write(kind: String, body: String) =
        textFile.writeSafely(text.put("kind", kind).put("body", body).toString())

    /** Copies the file, since access to it ends when the form closes. */
    fun addFile(uri: Uri, limit: Long) {
        val resolver = context.contentResolver
        val type = resolver.getType(uri) ?: "application/octet-stream"
        val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
            ?: uri.lastPathSegment
            ?: "file"
        val id = UUID.randomUUID().toString()
        val copy = File(dir, id)
        try {
            resolver.openInputStream(uri)!!.use { input ->
                copy.outputStream().use { input.copyTo(it, 1 shl 16) }
            }
            check(copy.length() <= limit) { "$name is larger than the ${limit shr 20} MB limit" }
        } catch (problem: Exception) {
            copy.delete()
            throw problem
        }
        val entry = JSONObject().put("id", id).put("name", name).put("type", type)
        saveFiles(text.optJSONArray("files").objects() + entry)
    }

    fun removeFile(id: String) {
        saveFiles(text.optJSONArray("files").objects().filter { it.getString("id") != id })
        File(dir, id).delete()
    }

    private fun saveFiles(files: List<JSONObject>) =
        textFile.writeSafely(text.put("files", JSONArray(files)).toString())

    /** The form was closed. What was written stays for next time, the screenshot and logs do not. */
    fun leave() {
        captureFile.delete()
        screenshotFile.delete()
        if (body.isBlank() && files.isEmpty()) dir.deleteRecursively()
    }

    /** Hands the note to the outbox and returns its place there. Renaming does it in one step. */
    fun submit(withScreenshot: Boolean, withLogs: Boolean): String {
        val note = checkNotNull(capture).put("kind", kind).put("body", body)
        if (!withLogs) note.put("logs", JSONArray())
        val attachments = files.map {
            Outbox.attachment(it.id, "file", it.name, it.type)
        }.toMutableList()
        if (withScreenshot && screenshot != null) {
            attachments.add(0, Outbox.attachment(SCREENSHOT, "screenshot", SCREENSHOT, "image/webp"))
        }
        return Outbox.add(context, dir, note, attachments)
    }

    private companion object {
        const val SCREENSHOT = "screenshot.webp"
    }
}

internal fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else List(length()) { getJSONObject(it) }
