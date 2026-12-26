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
import org.json.JSONObject
import java.util.concurrent.Executors

/** A line from your app's own logger. [level] is debug, info, warn or error. */
class LogEntry(
    /** Unix time in milliseconds, such as System.currentTimeMillis(). */
    @JvmField val time: Long,
    @JvmField val level: String,
    @JvmField val message: String,
)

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
     * Takes a screenshot and opens the note form. Does nothing while Errata is switched off, so it
     * is fine to leave your trigger in place all the time. Call it on the main thread.
     *
     * @param data Anything that helps explain the app's current state.
     * @param logs Lines from your app's own logger. Logcat is included without this.
     * @param screen The current screen. Apps with a single activity will want to pass their route.
     */
    @JvmStatic
    @JvmOverloads
    fun open(
        activity: Activity,
        data: JSONObject? = null,
        logs: List<LogEntry> = emptyList(),
        screen: String = activity.javaClass.simpleName,
    ) {
        if (opening || !isEnabled(activity)) return
        opening = true
        val context = activity.applicationContext
        val createdAt = System.currentTimeMillis()
        // Copied now, so that the app can carry on changing its own.
        val dataNow = data?.toString()
        val logsNow = logs.toList()
        takeScreenshot(activity) { screenshot ->
            disk.execute {
                val problem = runCatching {
                    val capture = capture(context, createdAt, screen, dataNow, logsNow)
                    Draft(context).begin(capture, screenshot)
                }.exceptionOrNull()
                main.post {
                    opening = false
                    if (problem == null) {
                        val form = Intent(context, NoteActivity::class.java)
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
}
