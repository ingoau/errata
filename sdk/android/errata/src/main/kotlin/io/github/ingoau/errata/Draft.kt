package io.github.ingoau.errata

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.util.UUID

internal class DraftFile(val id: String, val name: String, val type: String, val size: Long, val shared: Boolean)

/**
 * The note being written. It lives on disk from the start, so that it survives the system closing
 * the app while you are off making a screen recording. Only use it on [Errata.disk].
 */
internal class Draft(private val context: Context) {
    private val dir = File(errataDir(context), "draft")
    private val captureFile = File(dir, "capture.json")
    private val textFile = File(dir, "text.json")

    fun begin(capture: JSONObject) {
        dir.mkdirs()
        removeOffered()
        captureFile.writeSafely(capture.toString())
    }

    val capture: JSONObject?
        get() = runCatching { JSONObject(captureFile.readText()) }.getOrNull()

    private val text: JSONObject
        get() = runCatching { JSONObject(textFile.readText()) }.getOrElse { JSONObject() }

    val kind: String get() = text.optString("kind", "bug")
    val body: String get() = text.optString("body")

    val files: List<DraftFile>
        get() = text.optJSONArray("files").objects().map {
            val id = it.getString("id")
            DraftFile(id, it.getString("name"), it.getString("type"), File(dir, id).length(), it.optBoolean("shared"))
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
        copyFile(name, type, limit, false) { resolver.openInputStream(uri)!! }
    }

    fun offer(file: File, limit: Long) {
        val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
        copyFile(file.name, type ?: "application/octet-stream", limit, true) { file.inputStream() }
    }

    private fun copyFile(name: String, type: String, limit: Long, offered: Boolean, open: () -> InputStream) {
        val id = UUID.randomUUID().toString()
        val copy = File(dir, id)
        try {
            open().use { input ->
                copy.outputStream().use { output ->
                    val buffer = ByteArray(1 shl 16)
                    var size = 0L
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        size += count
                        check(size <= limit) { "$name exceeds the ${limit shr 20} MB limit." }
                        output.write(buffer, 0, count)
                    }
                }
            }
            val entry = JSONObject().put("id", id).put("name", name).put("type", type)
                .put("offered", offered)
            saveFiles(text.optJSONArray("files").objects() + entry)
        } catch (problem: Exception) {
            copy.delete()
            throw problem
        }
    }

    fun share(id: String, shared: Boolean) {
        val files = text.optJSONArray("files").objects()
        files.find { it.getString("id") == id }?.put("shared", shared)
        saveFiles(files)
    }

    fun removeFile(id: String) {
        saveFiles(text.optJSONArray("files").objects().filter { it.getString("id") != id })
        File(dir, id).delete()
    }

    private fun saveFiles(files: List<JSONObject>) =
        textFile.writeSafely(text.put("files", JSONArray(files)).toString())

    private fun removeOffered() {
        for (entry in text.optJSONArray("files").objects()) {
            if (entry.optBoolean("offered")) removeFile(entry.getString("id"))
        }
    }

    fun leave() {
        captureFile.delete()
        removeOffered()
        if (body.isBlank() && files.isEmpty()) dir.deleteRecursively()
    }

    /** Hands the note to the outbox and returns its place there. Renaming does it in one step. */
    fun submit(target: Target): String {
        val note = checkNotNull(capture).put("kind", kind).put("body", body)
        val attachments = files.map {
            check(it.size <= target.maxAttachmentBytes) { "${it.name} exceeds the attachment size limit" }
            JSONObject().put("path", it.id).put("name", it.name).put("type", it.type)
                .put("shared", it.shared)
        }
        return Outbox.add(context, dir, note, attachments, target)
    }
}

internal fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else List(length()) { getJSONObject(it) }
