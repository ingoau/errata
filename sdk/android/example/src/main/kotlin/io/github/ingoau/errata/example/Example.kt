package io.github.ingoau.errata.example

import android.app.Activity
import android.app.AlertDialog
import android.app.Application
import android.os.Bundle
import android.util.Log
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import io.github.ingoau.errata.Errata
import io.github.ingoau.errata.LogEntry
import org.json.JSONObject

class ExampleApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Errata.configure(this, commit = BuildConfig.GIT_COMMIT)
    }
}

class TimerActivity : Activity() {
    private var secondsLeft = 180

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val space = (20 * resources.displayMetrics.density).toInt()
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(space, space, space, space)
        }
        column.addView(TextView(this).apply { text = "3:00"; textSize = 56f })
        column.button("Start") {
            Log.i("Timer", "Started with $secondsLeft seconds")
        }
        column.button("Kettle") {
            Log.w("Kettle", "Temperature is missing, guessing 80°C")
            AlertDialog.Builder(this).setTitle("Kettle").setMessage("Is it 80°C?")
                .setPositiveButton("Write a note") { _, _ -> }
                .show()
                .getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener { report("kettle dialog") }
        }
        column.button("Crash") { error("The kettle boiled over") }

        // The switch belongs in the app's own developer settings.
        column.addView(TextView(this).apply { text = "Developer settings"; textSize = 20f; setPadding(0, space * 2, 0, 0) })
        column.addView(Switch(this).apply {
            text = "Errata"
            isChecked = Errata.isEnabled(context)
            setOnCheckedChangeListener { _, on -> Errata.setEnabled(context, on) }
        })
        column.button("Write a note") { report("timer") }
        setContentView(FrameLayout(this).apply { fitsSystemWindows = true; addView(column) })
    }

    private fun report(screen: String) = Errata.open(
        this,
        data = JSONObject().put("secondsLeft", secondsLeft),
        logs = listOf(LogEntry(System.currentTimeMillis(), "info", "Brew log: sencha, 3 minutes")),
        screen = screen,
    )

    private fun LinearLayout.button(label: String, onClick: (View) -> Unit) =
        addView(Button(context).apply { text = label; setOnClickListener(onClick) })
}
