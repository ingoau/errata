package io.github.ingoau.errata

import android.content.Context
import android.net.Uri
import org.json.JSONObject
import java.io.File

/** Where Errata keeps everything. Not part of backups, since a code belongs to one device. */
internal fun errataDir(context: Context) = File(context.noBackupFilesDir, "errata-v2")

internal data class Connection(val server: String, val token: String) {
    val host: String get() = Uri.parse(server).authority ?: server

    companion object {
        /** Reads a connection code, which is a URL: https://errata.example.com/connect#ed_token */
        fun parse(code: String): Connection? {
            val uri = Uri.parse(code.trim())
            val scheme = uri.scheme?.lowercase()
            val token = uri.fragment.orEmpty()
            if (scheme != "https" && scheme != "http") return null
            if (uri.authority.isNullOrEmpty() || !token.startsWith("ed_")) return null
            return Connection("$scheme://${uri.authority}", token)
        }
    }
}

/** What the server said about the connection. */
internal data class Destination(val server: String, val projectId: String, val userId: String) {
    fun json(): JSONObject = JSONObject().put("server", server)
        .put("projectId", projectId).put("userId", userId)

    companion object {
        fun read(value: JSONObject) = Destination(
            value.getString("server"), value.getString("projectId"), value.getString("userId")
        )
    }
}

internal class Target(
    val project: String,
    val device: String,
    val maxAttachmentBytes: Long,
    val destination: Destination,
)

internal class Settings private constructor(private val file: File) {
    @Volatile private var json = runCatching { JSONObject(file.readText()) }.getOrElse { JSONObject() }

    var enabled: Boolean
        get() = json.optBoolean("enabled")
        set(value) = save { put("enabled", value) }

    val connection: Connection?
        get() = json.optJSONObject("connection")?.let {
            Connection(it.getString("server"), it.getString("token"))
        }

    val target: Target?
        get() = json.optJSONObject("target")?.let {
            Target(it.getString("project"), it.getString("device"), it.getLong("maxAttachmentBytes"), Destination.read(it))
        }

    fun connect(connection: Connection?, target: Target?) = save {
        put("connection", connection?.let {
            JSONObject().put("server", it.server).put("token", it.token)
        })
        put("target", target?.let {
            it.destination.json().put("project", it.project).put("device", it.device)
                .put("maxAttachmentBytes", it.maxAttachmentBytes)
        })
    }

    @Synchronized
    fun refresh(checked: Connection, updated: Target) {
        if (connection == checked && target?.destination == updated.destination) {
            connect(checked, updated)
        }
    }

    @Synchronized
    private fun save(change: JSONObject.() -> Unit) {
        val next = JSONObject(json.toString()).apply(change)
        file.writeSafely(next.toString())
        json = next
    }

    companion object {
        private var instance: Settings? = null

        @Synchronized
        fun of(context: Context): Settings =
            instance ?: Settings(File(errataDir(context), "settings.json")).also { instance = it }
    }
}

/** Replaces the file in one step, so that a crash never leaves half of it behind. */
internal fun File.writeSafely(text: String) {
    parentFile!!.mkdirs()
    val temporary = File(path + ".tmp")
    temporary.outputStream().use {
        it.write(text.toByteArray())
        it.fd.sync()
    }
    check(temporary.renameTo(this)) { "Could not save $this" }
}
