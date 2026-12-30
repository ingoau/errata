package io.github.ingoau.errata

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.Toast
import java.io.File
import java.util.concurrent.Executors

/** Lets you write developer notes inside your own app and send them to your Errata server. */
object Errata {
    internal val main = Handler(Looper.getMainLooper())

    /** Everything that touches the draft runs here, one step at a time and in order. */
    internal val disk = Executors.newSingleThreadExecutor { Thread(it, "errata-disk") }

    internal var commit: String? = null
    private var opening = false

    /**
     * Call this from Application.onCreate(). It also sends notes left over from last time.
     *
     * @param commit The git commit the app was built from. Release builds already contain it if the
     *   Gradle project is at the root of its git repository, so you may not need this.
     */
    @JvmStatic
    @JvmOverloads
    fun configure(context: Context, commit: String? = null) {
        this.commit = commit
        if (isEnabled(context)) Outbox.sendLater(context)
    }

    /** Whether Errata is switched on. It is off until setEnabled(context, true). */
    @JvmStatic
    fun isEnabled(context: Context): Boolean = Settings.of(context).enabled

    /** Switches Errata on or off on this device, and remembers it. */
    @JvmStatic
    fun setEnabled(context: Context, enabled: Boolean) {
        Settings.of(context).enabled = enabled
        // While on, screen recordings can be shared to this app to start a note with them.
        context.packageManager.setComponentEnabledSetting(
            ComponentName(context.packageName, "io.github.ingoau.errata.ShareActivity"),
            if (enabled) PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            PackageManager.DONT_KILL_APP,
        )
        if (enabled) Outbox.sendLater(context)
    }

    /** Whether this device has been connected to an Errata project. */
    @JvmStatic
    fun isConnected(context: Context): Boolean = Settings.of(context).connection != null

    /** Forgets the connection, so that the next open() asks for a code again. */
    @JvmStatic
    fun disconnect(context: Context) = Settings.of(context).connect(null, null)

    /**
     * Opens the form if enabled. Call on the main thread.
     * @param attachments Files to copy on the disk thread and offer in the form.
     * @param screen The current screen. Apps with a single activity will want to pass their route.
     */
    @JvmStatic
    @JvmOverloads
    fun open(
        activity: Activity,
        attachments: List<File> = emptyList(),
        screen: String = activity.javaClass.simpleName,
    ) {
        if (opening || !isEnabled(activity)) return
        opening = true
        val context = activity.applicationContext
        val createdAt = System.currentTimeMillis()
        val offered = attachments.toList()
        disk.execute {
            val skipped = mutableListOf<String>()
            val problem = runCatching {
                val draft = Draft(context)
                draft.begin(capture(context, createdAt, screen))
                val limit = Settings.of(context).target?.maxAttachmentBytes ?: Long.MAX_VALUE
                for (file in offered) {
                    try {
                        draft.offer(file, limit)
                    } catch (error: Exception) {
                        skipped.add(file.name)
                    }
                }
            }.exceptionOrNull()
            main.post {
                opening = false
                if (problem == null) {
                    val form = Intent(context, NoteActivity::class.java)
                    if (skipped.isNotEmpty()) {
                        form.putExtra("skipped", "Could not attach: ${skipped.joinToString()}")
                    }
                    context.startActivity(form.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } else {
                    Log.e("Errata", "Could not open the form", problem)
                    val reason = problem.message?.let { ": $it" }.orEmpty()
                    Toast.makeText(context, "Could not open Errata$reason", Toast.LENGTH_LONG)
                        .show()
                }
            }
        }
    }
}
