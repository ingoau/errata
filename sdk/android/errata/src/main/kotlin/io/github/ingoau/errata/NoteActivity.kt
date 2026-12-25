package io.github.ingoau.errata

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.text.format.Formatter
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

/** The note form, and the page that connects this device. Everything written is kept in [Draft]. */
internal class NoteActivity : Activity() {
    private enum class Page { LOADING, CONNECT, WRITE, SENDING, SENT, SAVED }

    private val settings by lazy { Settings.of(this) }
    private val draft by lazy { Draft(applicationContext) }
    private lateinit var frame: FrameLayout

    private var page = Page.LOADING
    private var problem = ""

    // The note, as far as the page shows it.
    private var kind = "bug"
    private var body = ""
    private var files = emptyList<DraftFile>()
    private var screenshot: Bitmap? = null
    private var logLines = 0
    private var withScreenshot = true
    private var withLogs = true

    /** How many files are being copied right now. */
    private var copying = 0

    /** This note's place in the outbox, once it is there. Connecting again then sends it. */
    private var saved: String? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        frame = FrameLayout(this)
        frame.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val space = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or
                        WindowInsets.Type.displayCutout()
                )
                view.setPadding(space.left, space.top, space.right, space.bottom)
            }
            insets
        }
        @Suppress("DEPRECATION") // From Android 15 on this is always the case.
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        setContentView(frame)

        if (state == null) {
            start(intent, fresh = true)
        } else {
            withScreenshot = state.getBoolean("withScreenshot", true)
            withLogs = state.getBoolean("withLogs", true)
            saved = state.getString("saved")
            val id = saved
            if (id == null) load()
            else if (Outbox.contains(this, id)) deliver()
            else finishAndRemoveTask()
        }
    }

    override fun onSaveInstanceState(state: Bundle) {
        super.onSaveInstanceState(state)
        state.putBoolean("withScreenshot", withScreenshot)
        state.putBoolean("withLogs", withLogs)
        state.putString("saved", saved)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        start(intent, fresh = saved != null)
    }

    override fun onDestroy() {
        if (isFinishing && saved == null) Errata.disk.execute { draft.leave() }
        super.onDestroy()
    }

    /** @param fresh Whether something shared to Errata begins a note instead of joining this one. */
    private fun start(intent: Intent, fresh: Boolean) {
        saved = null
        problem = ""
        withScreenshot = true
        withLogs = true
        if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) {
            return load()
        }
        val now = System.currentTimeMillis()
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)
        Errata.disk.execute {
            if (fresh) draft.begin(capture(applicationContext, now, null, null, emptyList()), null)
            if (text != null) draft.write(draft.kind, "${draft.body}\n$text".trim())
        }
        load()
        addFiles(sharedFiles(intent))
    }

    @Suppress("DEPRECATION")
    private fun sharedFiles(intent: Intent): List<Uri> =
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
        } else {
            listOfNotNull(intent.getParcelableExtra(Intent.EXTRA_STREAM))
        }

    /** Reads the draft, then shows it. */
    private fun load() = Errata.disk.execute {
        val capture = draft.capture
        val lines = capture?.getJSONArray("logs")?.length() ?: 0
        val picture = draft.screenshot?.let {
            BitmapFactory.decodeFile(it.path, BitmapFactory.Options().apply { inSampleSize = 2 })
        }
        val kindNow = draft.kind
        val bodyNow = draft.body
        val filesNow = draft.files
        runOnUiThread {
            if (capture == null) return@runOnUiThread finishAndRemoveTask()
            logLines = lines
            screenshot = picture
            kind = kindNow
            body = bodyNow
            files = filesNow
            show(if (settings.connection == null) Page.CONNECT else Page.WRITE)
            checkConnection()
        }
    }

    private fun save() {
        val kindNow = kind
        val bodyNow = body
        Errata.disk.execute { draft.write(kindNow, bodyNow) }
    }

    /** Runs alongside writing, so that a revoked code is noticed before the note is sent. */
    private fun checkConnection() {
        val connection = settings.connection ?: return
        Outbox.network.execute {
            try {
                settings.connect(connection, Outbox.lookUp(connection))
            } catch (error: SendException) {
                if (error.disconnected) runOnUiThread {
                    if (page != Page.WRITE) return@runOnUiThread
                    problem = "This device was disconnected from Errata. You can still write your " +
                        "note, then connect again."
                    show(Page.WRITE)
                }
            }
        }
    }

    private fun show(next: Page) {
        if (isDestroyed) return
        page = next
        val content = when (next) {
            Page.LOADING -> View(this)
            Page.CONNECT -> connectPage()
            Page.WRITE -> writePage()
            else -> resultPage()
        }
        frame.removeAllViews()
        val width = minOf(resources.displayMetrics.widthPixels, dp(600))
        frame.addView(content, FrameLayout.LayoutParams(width, -1, Gravity.CENTER_HORIZONTAL))
        frame.requestApplyInsets()
    }

    private fun page(title: String, content: LinearLayout.() -> Unit, footer: LinearLayout.() -> Unit) =
        column(0) {
            val header = row(8) {
                setPadding(dp(20), dp(6), dp(8), dp(6))
                add(text(title, 20f).apply {
                    typeface = medium
                    if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
                }, weight = 1f)
                val close = ImageButton(context).apply {
                    setImageResource(R.drawable.errata_close)
                    contentDescription = "Close"
                    background = null
                    setOnClickListener { finishAndRemoveTask() }
                }
                addView(close, dp(48), dp(48))
            }
            add(header)
            val scroll = ScrollView(context).apply {
                isFillViewport = true
                addView(column(14) {
                    setPadding(dp(20), dp(4), dp(20), dp(16))
                    content()
                })
            }
            add(scroll, weight = 1f)
            add(column(4) {
                setPadding(dp(20), dp(8), dp(20), dp(12))
                footer()
            })
        }

    private fun connectPage(): View {
        val code = field("https://…/connect#ed_…")
        val connect = { connect(code.text.toString()) }
        return page("Connect to Errata", {
            add(text("In Errata, open this app’s project and add a device. Then scan the QR code it shows."))
            add(button("Scan QR code", primary = true, onClick = ::scan))
            add(quiet("Or paste the connection code"))
            add(code.apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                imeOptions = EditorInfo.IME_ACTION_GO
                contentDescription = "Connection code"
                setOnEditorActionListener { _, _, _ -> connect(); true }
            })
            if (problem.isNotEmpty()) add(problem(problem))
            val waiting = Outbox.count(context)
            if (waiting > 0) {
                val notes = if (waiting == 1) "A note is" else "$waiting notes are"
                add(quiet("$notes waiting here and will be sent once you connect."))
            }
        }) {
            add(row(12) {
                gravity = Gravity.END
                if (settings.connection != null && saved == null) {
                    add(button("Cancel") { problem = ""; show(Page.WRITE) })
                }
                add(button("Connect") { connect() })
            })
        }
    }

    private fun scan() {
        val options = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .enableAutoZoom()
            .build()
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener { connect(it.rawValue.orEmpty()) }
            .addOnFailureListener {
                problem = "The scanner did not open (${it.message}). Paste the code instead."
                show(Page.CONNECT)
            }
    }

    private fun connect(code: String) {
        val connection = Connection.parse(code)
        if (connection == null) {
            problem = "That is not a connection code. It looks like https://…/connect#ed_…"
            return show(Page.CONNECT)
        }
        Outbox.network.execute {
            val result = runCatching { settings.connect(connection, Outbox.lookUp(connection)) }
            runOnUiThread {
                problem = result.exceptionOrNull()?.message.orEmpty()
                if (problem.isNotEmpty()) {
                    show(Page.CONNECT)
                } else if (saved != null) {
                    deliver()
                } else {
                    show(Page.WRITE)
                    Outbox.sendLater(applicationContext)
                }
            }
        }
    }

    private fun writePage(): View {
        val kinds = listOf("bug" to "Bug", "idea" to "Idea", "other" to "Other")
        return page("New note", {
            add(segments(kinds, kind) { kind = it; save() }.apply { contentDescription = "Kind" })
            add(field("What is wrong, or what would be better?").apply {
                contentDescription = "Note"
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                    InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
                filters = arrayOf(android.text.InputFilter.LengthFilter(100_000))
                gravity = Gravity.TOP
                minLines = 5
                setText(body)
                setSelection(text.length)
                addTextChangedListener(onChange { body = it; save() })
                if (body.isEmpty()) requestFocus()
            })
            if (problem.isNotEmpty()) add(problem(problem))
            screenshot?.let { picture ->
                val image = ImageView(context).apply {
                    setImageBitmap(picture)
                    adjustViewBounds = true
                    maxHeight = dp(200)
                    alpha = if (withScreenshot) 1f else 0.25f
                    contentDescription = "Screenshot of the app"
                    foreground = context.getDrawable(R.drawable.errata_frame)
                }
                add(check("Include screenshot", withScreenshot) {
                    withScreenshot = it
                    image.alpha = if (it) 1f else 0.25f
                }, wide = false)
                add(image, wide = false)
            }
            if (logLines > 0) {
                val label = "Include $logLines log ${if (logLines == 1) "line" else "lines"}"
                add(check(label, withLogs) { withLogs = it }, wide = false)
            }
            for (file in files) add(row(8) {
                val size = Formatter.formatShortFileSize(context, file.size)
                add(text("${file.name}, $size").apply {
                    maxLines = 2
                    ellipsize = android.text.TextUtils.TruncateAt.MIDDLE
                }, weight = 1f)
                add(link("Remove", "Remove ${file.name}") {
                    Errata.disk.execute { draft.removeFile(file.id) }
                    load()
                })
            })
            if (copying > 0) add(quiet("Copying ${if (copying == 1) "a file" else "$copying files"}…"))
        }) {
            add(row(12) {
                add(button("Attach files", onClick = ::pickFiles))
                add(View(context), weight = 1f)
                add(button("Send note", primary = true, onClick = ::submit).apply {
                    isEnabled = copying == 0
                    alpha = if (isEnabled) 1f else 0.5f
                })
            })
            add(row(4) {
                val target = settings.target
                add(quiet(
                    if (target == null) "Connected to Errata."
                    else "Goes to ${target.project} as ${target.device}."
                ), weight = 1f)
                add(link("Change", "Change the connection") { problem = ""; show(Page.CONNECT) })
            })
        }
    }

    private fun onChange(action: (String) -> Unit) = object : TextWatcher {
        override fun afterTextChanged(text: Editable) = action(text.toString())
        override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) {}
        override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) {}
    }

    private fun pickFiles() {
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        @Suppress("DEPRECATION")
        startActivityForResult(pick, 1)
    }

    @Deprecated("Its replacement is in AndroidX, which apps may not use")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (resultCode != RESULT_OK || data == null) return
        val clip: ClipData? = data.clipData
        val chosen = if (clip == null) listOf(data.data) else List(clip.itemCount) { clip.getItemAt(it).uri }
        addFiles(chosen.filterNotNull())
    }

    private fun addFiles(uris: List<Uri>) {
        if (uris.isEmpty()) return
        copying += uris.size
        problem = ""
        if (page == Page.WRITE) show(Page.WRITE)
        val limit = settings.target?.maxAttachmentBytes ?: Long.MAX_VALUE
        for (uri in uris) Errata.disk.execute {
            val result = runCatching { draft.addFile(uri, limit) }
            runOnUiThread {
                copying--
                result.exceptionOrNull()?.let { problem = it.message ?: "$it" }
            }
        }
        load()
    }

    private fun submit() {
        if (body.isBlank()) {
            problem = "Write something first."
            return show(Page.WRITE)
        }
        problem = ""
        Errata.disk.execute {
            // Saved first and sent second, so that nothing is lost if sending goes wrong.
            val result = runCatching { draft.submit(withScreenshot, withLogs) }
            runOnUiThread {
                result.onSuccess {
                    saved = it
                    deliver()
                }.onFailure {
                    problem = "This device could not save the note: ${it.message}"
                    show(Page.WRITE)
                }
            }
        }
    }

    private fun deliver() {
        val id = saved ?: return
        problem = ""
        show(Page.SENDING)
        val context = applicationContext
        Outbox.sendLater(context) // In case the app does not live long enough to finish.
        Outbox.network.execute {
            val result = runCatching { Outbox.flush(context) }
            // The problem may have been with an older note.
            val sent = !Outbox.contains(context, id)
            runOnUiThread {
                if (saved != id) return@runOnUiThread
                problem = if (sent) "" else result.exceptionOrNull()?.message.orEmpty()
                show(if (sent) Page.SENT else Page.SAVED)
                if (sent) frame.postDelayed({ if (saved == id) finishAndRemoveTask() }, 1200)
            }
        }
    }

    private fun resultPage(): View = page("Your note", {
        when (page) {
            Page.SENDING -> {
                add(row(14) {
                    addView(ProgressBar(context), dp(28), dp(28))
                    add(text("Sending…"), weight = 1f)
                })
                add(quiet("You can close this and carry on. It finishes in the background."))
            }
            Page.SENT -> add(text("Sent").apply {
                typeface = medium
                accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            })
            else -> {
                add(text("Your note is saved on this device and will be sent as soon as that works."))
                add(problem(problem))
            }
        }
    }) {
        if (page == Page.SAVED) add(row(12) {
            add(button("Connect again") { problem = ""; show(Page.CONNECT) })
            add(View(context), weight = 1f)
            add(button("Close", primary = true) { finishAndRemoveTask() })
        })
    }
}
