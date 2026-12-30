package io.github.ingoau.errata

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.URL
import java.net.UnknownHostException
import java.util.UUID
import java.util.concurrent.Executors

/** @param status The HTTP status, or 0 if the server could not be reached. */
internal class SendException(message: String, val status: Int) : Exception(message) {
    /** The server no longer accepts this device's code. */
    val disconnected get() = status == 401 || status == 403
}

/** What the list of pending notes shows of a note. */
internal class PendingNote(
    val id: String, val title: String, val createdAt: Long, val files: Int,
    val destination: Destination, val project: String,
)

/** Notes waiting on this device until the server has all of them, each in a folder of its own. */
internal object Outbox {
    /** Only one note is sent at a time. */
    val network = Executors.newSingleThreadExecutor { Thread(it, "errata-send") }

    /** Tells the open form that a note was sent, which may have happened in the background. */
    @Volatile
    var onSent: Runnable? = null

    private const val NOTE = "note.json"
    private const val JOB_ID = 0x45727261

    private fun dir(context: Context) = File(errataDir(context), "outbox")

    private fun items(context: Context) =
        dir(context).listFiles().orEmpty().filter { File(it, NOTE).exists() }
            .sortedBy { File(it, NOTE).lastModified() }

    fun count(context: Context) = items(context).size

    fun contains(context: Context, id: String) = File(dir(context), id).exists()

    fun pending(context: Context) = items(context).mapNotNull { dir ->
        runCatching {
            val item = JSONObject(File(dir, NOTE).readText())
            val note = item.getJSONObject("note")
            val title = note.getString("body").trim().lineSequence().first()
            val target = item.getJSONObject("target")
            PendingNote(
                dir.name, title, note.getLong("createdAt"), item.getJSONArray("files").length(),
                Destination.read(target), target.getString("project"),
            )
        }.getOrNull() // It was sent just now.
    }.sortedBy { it.createdAt }

    fun delete(context: Context, id: String) = File(dir(context), id).deleteRecursively()

    /** Turns a folder with a note's files into a waiting note. */
    fun add(context: Context, from: File, note: JSONObject, files: List<JSONObject>, target: Target): String {
        val id = UUID.randomUUID().toString()
        val item = JSONObject()
            .put("target", target.destination.json().put("project", target.project))
            .put("note", note).put("files", JSONArray(files))
        File(from, NOTE).writeSafely(item.toString())
        dir(context).mkdirs()
        check(from.renameTo(File(dir(context), id))) { "Could not save the note" }
        return id
    }

    /** Sends notes bound to the current destination. Throws the first problem it runs into. */
    fun flush(context: Context) {
        val connection = Settings.of(context).connection
            ?: throw SendException("This device is not connected to Errata", 401)
        val destination = lookUp(connection).destination
        var problem: SendException? = null
        for (item in items(context)) {
            try {
                send(connection, destination, item)
            } catch (error: SendException) {
                problem = problem ?: error
                // Without a connection the others would only fail as well.
                if (error.status == 0 || error.disconnected) break
            }
        }
        problem?.let { throw it }
    }

    /** Sends one note, remembering each finished step so that a retry carries on from there. */
    private fun send(connection: Connection, destination: Destination, dir: File) {
        val file = File(dir, NOTE)
        val item = JSONObject(file.readText())
        if (Destination.read(item.getJSONObject("target")) != destination) return
        val files = item.getJSONArray("files").objects()
        val save = { file.writeSafely(item.toString()) }

        if (!item.has("progress")) {
            item.put(
                "progress",
                JSONObject()
                    .put("noteId", UUID.randomUUID().toString()).put("created", false)
            )
            files.forEach { it.put("id", UUID.randomUUID().toString()).put("sent", false) }
            save()
        }
        val progress = item.getJSONObject("progress")
        if (!progress.getBoolean("created")) {
            val attachments = files.map {
                JSONObject().put("id", it["id"]).put("shared", it["shared"]).put("name", it["name"])
                    .put("type", it["type"]).put("size", File(dir, it.getString("path")).length())
            }
            val payload = JSONObject(item.getJSONObject("note").toString())
                .put("id", progress["noteId"]).put("attachments", JSONArray(attachments))
            call(connection, "POST", "notes", payload)
            progress.put("created", true)
            save()
        }
        for (entry in files.filterNot { it.getBoolean("sent") }) {
            try {
                val id = entry.getString("id")
                call(connection, "PUT", "attachments/$id", File(dir, entry.getString("path")))
            } catch (error: SendException) {
                // Somebody already deleted the note or this file, so there is nothing left to send.
                if (error.status != 404) throw error
            }
            entry.put("sent", true)
            save()
        }
        dir.deleteRecursively()
        onSent?.run()
    }

    /** Checks a connection code and finds out which project it belongs to. */
    fun lookUp(connection: Connection): Target {
        val me = JSONObject(call(connection, "GET", "me"))
        return Target(
            me.getString("project"), me.getString("device"), me.getLong("maxAttachmentBytes"),
            Destination(connection.server, me.getString("projectId"), me.getString("userId")),
        )
    }

    /** @param body JSON or a file. */
    private fun call(connection: Connection, method: String, path: String, body: Any? = null): String {
        val http = URL("${connection.server}/api/v1/$path").openConnection() as HttpURLConnection
        try {
            http.instanceFollowRedirects = false
            http.requestMethod = method
            http.connectTimeout = 15_000
            http.readTimeout = 60_000
            http.setRequestProperty("Accept", "application/json")
            http.setRequestProperty("Authorization", "Bearer ${connection.token}")
            if (body is File) {
                http.setRequestProperty("Content-Type", "application/octet-stream")
                http.setFixedLengthStreamingMode(body.length())
                http.doOutput = true
                http.outputStream.use { output -> body.inputStream().use { it.copyTo(output, 1 shl 16) } }
            } else if (body != null) {
                val bytes = body.toString().toByteArray()
                http.setRequestProperty("Content-Type", "application/json")
                http.setFixedLengthStreamingMode(bytes.size)
                http.doOutput = true
                http.outputStream.use { it.write(bytes) }
            }
            val status = http.responseCode
            if (status in 200..299) return http.inputStream.bufferedReader().use { it.readText() }
            val message = runCatching {
                JSONObject(http.errorStream.bufferedReader().use { it.readText() }).getString("message")
            }.getOrDefault("Server returned $status")
            throw SendException(message, status)
        } catch (error: IOException) {
            // Being offline explains itself. A rejected certificate or blocked plain HTTP does not.
            val offline = error is ConnectException || error is UnknownHostException
            val reason = if (offline) "" else " (${error.message})"
            throw SendException("Could not reach ${connection.host}$reason", 0)
        } finally {
            http.disconnect()
        }
    }

    /** Leaves it to Android to send what is waiting once there is a network, and to keep trying. */
    fun sendLater(context: Context) {
        if (Settings.of(context).connection == null || count(context) == 0) return
        val job = JobInfo.Builder(JOB_ID, ComponentName(context, SendJob::class.java))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .build()
        context.getSystemService(JobScheduler::class.java).schedule(job)
    }
}

/** Sends waiting notes in the background. Android repeats it, less and less often, if it fails. */
internal class SendJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Outbox.network.execute {
            val problem = runCatching { Outbox.flush(this) }.exceptionOrNull()
            // With a revoked code there is no point until the device is connected again.
            jobFinished(params, problem != null && (problem as? SendException)?.disconnected != true)
        }
        return true
    }

    override fun onStopJob(params: JobParameters) = true
}
