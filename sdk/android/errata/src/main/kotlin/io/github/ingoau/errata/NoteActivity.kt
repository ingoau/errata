package io.github.ingoau.errata

import android.annotation.TargetApi
import android.app.Activity
import android.content.ClipData
import android.content.ContentResolver
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.text.format.DateUtils
import android.text.format.Formatter
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.Space
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

/** The note form, and the page that connects this device. Everything written is kept in [Draft]. */
internal class NoteActivity : Activity() {
    private enum class Page { LOADING, CONNECT, WRITE, PENDING, SENDING, SENT, SAVED }

    private val settings by lazy { Settings.of(this) }
    private val draft by lazy { Draft(applicationContext) }
    private lateinit var frame: FrameLayout

    private var page = Page.LOADING
    private var problem = ""

    /** The server no longer takes this device's code, so waiting will not help. */
    private var disconnected = false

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

    private var code = ""
    private var connecting = false

    /** Notes from before that still have to be sent. */
    private var pending = emptyList<PendingNote>()
    private var sendingPending = false
    private val onSent = Runnable { countAgain() }

    /** The pending note that is deleted if its button is pressed once more. */
    private var deleting: String? = null

    /** This note's place in the outbox, once it is there. Connecting again then sends it. */
    private var saved: String? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        frame = object : FrameLayout(this) {
            /** Keeps lines readable on tablets and in landscape. */
            override fun onMeasure(width: Int, height: Int) {
                val room = MeasureSpec.getSize(width) - paddingLeft - paddingRight
                val side = maxOf(0, (room - dp(600)) / 2)
                (getChildAt(0)?.layoutParams as? LayoutParams)?.setMargins(side, 0, side, 0)
                super.onMeasure(width, height)
            }
        }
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
        Outbox.onSent = onSent

        if (state == null) {
            start(intent, fresh = true)
        } else {
            withScreenshot = state.getBoolean("withScreenshot", true)
            withLogs = state.getBoolean("withLogs", true)
            saved = state.getString("saved")
            val id = saved
            if (id == null) load()
            else if (Outbox.contains(this, id)) deliver()
            else finish()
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
        // The next form may be open already.
        if (Outbox.onSent === onSent) Outbox.onSent = null
        super.onDestroy()
    }

    override fun finish() {
        if (saved == null) Errata.disk.execute { draft.leave() }
        super.finish()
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
        val pendingNow = Outbox.pending(this)
        runOnUiThread {
            if (capture == null) return@runOnUiThread finish()
            logLines = lines
            screenshot = picture
            kind = kindNow
            body = bodyNow
            files = filesNow
            pending = pendingNow
            show(if (settings.connection == null) Page.CONNECT else Page.WRITE)
            checkConnection()
        }
    }

    /** Notes can be sent while the form is open. */
    private fun countAgain() = Errata.disk.execute {
        val pendingNow = Outbox.pending(applicationContext)
        runOnUiThread {
            pending = pendingNow
            update()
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
                    update()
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
            Page.PENDING -> pendingPage()
            else -> resultPage()
        }
        frame.removeAllViews()
        frame.addView(content)
        update()
        frame.requestApplyInsets()
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.unregisterOnBackInvokedCallback(onBack)
            if (canGoBack()) {
                onBackInvokedDispatcher.registerOnBackInvokedCallback(PRIORITY_DEFAULT, onBack)
            }
        }
    }

    @get:TargetApi(33)
    private val onBack by lazy { OnBackInvokedCallback(::back) }

    @Deprecated("Only used before Android 13")
    override fun onBackPressed() {
        @Suppress("DEPRECATION")
        if (canGoBack()) back() else super.onBackPressed()
    }

    /** Whether this page was opened from the form, and closing it should not close the form. */
    private fun canGoBack() = page == Page.PENDING ||
        page == Page.CONNECT && settings.connection != null && saved == null

    private fun back() {
        problem = ""
        show(Page.WRITE)
    }

    /** Brings the parts that change up to date, without disturbing what is being typed. */
    private var update: () -> Unit = {}

    private fun page(
        title: String,
        content: LinearLayout.() -> Unit,
        action: View? = null,
        footer: (LinearLayout.() -> Unit)? = null,
    ) =
        column(0) {
            val header = row(8) {
                setPadding(dp(20), dp(6), dp(8), dp(6))
                add(text(title, 20f).apply {
                    typeface = medium
                    if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
                }, weight = 1f)
                if (action != null) add(action, wide = false)
                addView(iconButton(R.drawable.errata_close, "Close") { finish() }, dp(48), dp(48))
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
            if (footer != null) add(column(4) {
                setPadding(dp(20), dp(8), dp(20), dp(12))
                footer()
            })
        }

    private fun connectPage(): View {
        fetchScanner()
        val message = problem("")
        val connect = button("Connect") { connect(code) }
        val waiting = quiet("")
        update = {
            message.showText(problem)
            waiting.showText(
                if (pending.isEmpty()) "" else "${pendingNotes()} will be sent once you connect."
            )
            connect.isEnabled = !connecting
            connect.text = if (connecting) "Connecting…" else "Connect"
        }
        return page("Connect to Errata", {
            add(text("Open this app’s project in Errata, add a device, and scan the QR code."))
            add(button("Scan QR code", primary = true, onClick = ::scan))
            val label = quiet("Or paste the connection code")
            add(label)
            add(field("https://…/connect#ed_…").apply {
                id = View.generateViewId()
                label.labelFor = id
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                imeOptions = EditorInfo.IME_ACTION_GO
                setText(code)
                addTextChangedListener(onChange { code = it })
                setOnEditorActionListener { _, _, _ -> connect(code); true }
            })
            add(message)
            add(row(12) {
                gravity = Gravity.END
                if (canGoBack()) {
                    add(button("Cancel", onClick = ::back), wide = false)
                }
                add(connect, wide = false)
            })
            add(waiting)
        })
    }

    private fun pendingNotes() = "${pending.size} pending ${if (pending.size == 1) "note" else "notes"}"

    private val scanner by lazy {
        val options = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .enableAutoZoom()
            .build()
        GmsBarcodeScanning.getClient(this, options)
    }

    /** Google Play services downloads its scanner when an app first asks for it. */
    private fun fetchScanner() {
        ModuleInstall.getClient(this)
            .installModules(ModuleInstallRequest.newBuilder().addApi(scanner).build())
    }

    private fun scan() {
        scanner.startScan()
            .addOnSuccessListener { connect(it.rawValue.orEmpty()) }
            .addOnFailureListener {
                val code = (it as? MlKitException)?.errorCode
                problem = if (code == MlKitException.CODE_SCANNER_UNAVAILABLE) {
                    "Google Play services is still downloading the QR scanner. Try again in a " +
                        "minute, or paste the connection code."
                } else {
                    "Could not open the QR scanner. Paste the connection code instead. (${it.message})"
                }
                update()
            }
    }

    private fun connect(code: String) {
        if (connecting) return
        val connection = Connection.parse(code)
        if (connection == null) {
            problem = "Invalid connection code. It should look like https://…/connect#ed_…"
            return update()
        }
        problem = ""
        connecting = true
        update()
        Outbox.network.execute {
            val result = runCatching { settings.connect(connection, Outbox.lookUp(connection)) }
            runOnUiThread {
                connecting = false
                problem = result.exceptionOrNull()?.message.orEmpty()
                if (problem.isNotEmpty() || page != Page.CONNECT) return@runOnUiThread update()
                this.code = ""
                if (saved != null) {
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
        val message = problem("")
        val attached = column(0) {}
        val send = button("Send note", primary = true, onClick = ::submit)
        val waiting = link("") {
            problem = ""
            disconnected = false
            deleting = null
            show(Page.PENDING)
        }
        update = {
            waiting.showText(if (pending.isEmpty()) "" else "${pending.size} pending")
            waiting.contentDescription = pendingNotes()
            message.showText(problem)
            attached.removeAllViews()
            for (file in files) attached.add(fileRow(file))
            if (copying > 0) {
                attached.add(quiet("Copying ${if (copying == 1) "1 file" else "$copying files"}…"))
            }
            attached.visibility = if (attached.childCount > 0) View.VISIBLE else View.GONE
            send.isEnabled = copying == 0
            send.alpha = if (send.isEnabled) 1f else 0.5f
        }
        return page("New note", {
            add(segments(kinds, kind) { kind = it; save() }.apply { contentDescription = "Kind" })
            add(field("Describe the bug or idea").apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                    InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
                filters = arrayOf(InputFilter.LengthFilter(100_000))
                gravity = Gravity.TOP
                minLines = 5
                setText(body)
                setSelection(text.length)
                addTextChangedListener(onChange { body = it; save() })
                if (Build.VERSION.SDK_INT >= 31) attachPasted(this)
                if (body.isEmpty()) requestFocus()
            })
            add(message)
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
                }, wide = false).outdent(start = 7)
                add(image, wide = false)
            }
            if (logLines > 0) {
                val label = "Include $logLines log ${if (logLines == 1) "line" else "lines"}"
                add(check(label, withLogs) { withLogs = it }, wide = false).outdent(start = 7)
            }
            add(attached)
        }, waiting) {
            add(row(12) {
                add(button("Attach files", onClick = ::pickFiles))
                add(Space(context), weight = 1f)
                add(send)
            })
            add(row(4) {
                val target = settings.target
                add(quiet(
                    if (target == null) "Connected to Errata."
                    else "Goes to ${target.project} as ${target.device}."
                ), weight = 1f)
                add(link("Change", "Change connection") { problem = ""; show(Page.CONNECT) })
                    .outdent(end = 8)
            })
        }
    }

    private fun fileRow(file: DraftFile) = row(8) {
        val size = Formatter.formatShortFileSize(context, file.size)
        add(text("${file.name}, $size").apply {
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.MIDDLE
        }, weight = 1f)
        add(link("Remove", "Remove ${file.name}") {
            Errata.disk.execute {
                draft.removeFile(file.id)
                showFiles()
            }
        }).outdent(end = 8)
    }

    /** Call this on the disk thread, once the draft's files have changed. */
    private fun showFiles() {
        val filesNow = draft.files
        runOnUiThread {
            files = filesNow
            update()
        }
    }

    private fun pendingPage(): View {
        val intro = text("")
        val message = problem("")
        val list = column(8) {}
        val send = button("Send now", primary = true) {
            problem = ""
            if (disconnected) return@button show(Page.CONNECT)
            sendingPending = true
            update()
            changePending { Outbox.flush(applicationContext) }
        }
        update = {
            intro.text = if (pending.isEmpty()) "No pending notes." else savedHere(pending.size)
            message.showText(problem)
            list.removeAllViews()
            for (note in pending) list.add(pendingRow(note))
            send.visibility = if (pending.isEmpty()) View.GONE else View.VISIBLE
            send.isEnabled = !sendingPending
            send.text = when {
                sendingPending -> "Sending…"
                disconnected -> "Connect again"
                else -> "Send now"
            }
        }
        return page("Pending notes", {
            add(intro)
            add(list)
            add(message)
        }) {
            add(row(12) {
                add(button("Back", onClick = ::back))
                add(Space(context), weight = 1f)
                add(send)
            })
        }
    }

    private fun pendingRow(note: PendingNote) = row(8) {
        add(column(0) {
            add(text(note.title).apply {
                maxLines = 2
                ellipsize = TextUtils.TruncateAt.END
            })
            val time = DateUtils.formatDateTime(
                context, note.createdAt,
                DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_ALL,
            )
            val files = when (note.files) {
                0 -> ""
                1 -> ", 1 attachment"
                else -> ", ${note.files} attachments"
            }
            add(quiet(time + files))
        }, weight = 1f)
        val sure = deleting == note.id
        add(link(
            if (sure) "Confirm delete" else "Delete",
            if (sure) "Confirm delete ${note.title}" else "Delete ${note.title}",
        ) {
            deleting = note.id
            if (sure) changePending { Outbox.delete(applicationContext, note.id) } else update()
        }.apply {
            if (sure) setTextColor(getColor(R.color.errata_red))
        }).outdent(end = 8)
    }

    /** Waits its turn, so that a note is never deleted halfway through being sent. */
    private fun changePending(change: () -> Unit) = Outbox.network.execute {
        val result = runCatching(change)
        val pendingNow = Outbox.pending(applicationContext)
        runOnUiThread {
            pending = pendingNow
            sendingPending = false
            val error = result.exceptionOrNull()
            if (page == Page.PENDING && error != null) failed(error)
            update()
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

    /** Images that are pasted into the field, or come from the keyboard, get attached. */
    @TargetApi(31)
    private fun attachPasted(field: EditText) =
        field.setOnReceiveContentListener(arrayOf("image/*", "video/*")) { _, content ->
            val clip = content.clip
            // Links can be addresses as well, and are left for the field to insert as text.
            val pasted = List(clip.itemCount) { clip.getItemAt(it).uri }
                .filter { it?.scheme == ContentResolver.SCHEME_CONTENT }
            addFiles(pasted)
            if (pasted.isEmpty()) content else null
        }

    private fun addFiles(uris: List<Uri>) {
        if (uris.isEmpty()) return
        copying += uris.size
        problem = ""
        update()
        val limit = settings.target?.maxAttachmentBytes ?: Long.MAX_VALUE
        for (uri in uris) Errata.disk.execute {
            val result = runCatching { draft.addFile(uri, limit) }
            runOnUiThread {
                copying--
                result.exceptionOrNull()?.let { problem = it.message ?: "$it" }
            }
            showFiles()
        }
    }

    private fun submit() {
        if (body.isBlank()) {
            problem = "Write a note first."
            return update()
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
                    problem = "Could not save the note on this device: ${it.message}"
                    update()
                }
            }
        }
    }

    private fun failed(error: Throwable) {
        problem = error.message ?: "Could not send. Try again."
        disconnected = (error as? SendException)?.disconnected == true
    }

    private fun savedHere(notes: Int) = "Saved on this device. " + when {
        !disconnected -> "Errata retries automatically when connected."
        notes == 1 -> "Connect again to send it."
        else -> "Connect again to send them."
    }

    private fun deliver() {
        val id = saved ?: return
        problem = ""
        disconnected = false
        show(Page.SENDING)
        val context = applicationContext
        Outbox.sendLater(context) // In case the app does not live long enough to finish.
        Outbox.network.execute {
            val result = runCatching { Outbox.flush(context) }
            // The problem may have been with an older note.
            val sent = !Outbox.contains(context, id)
            runOnUiThread {
                if (saved != id) return@runOnUiThread
                val error = result.exceptionOrNull()
                if (error != null && !sent) failed(error)
                show(if (sent) Page.SENT else Page.SAVED)
                if (sent) frame.postDelayed({ if (saved == id) finish() }, 1200)
            }
        }
    }

    private fun resultPage(): View = page("Your note", {
        update = {}
        when (page) {
            Page.SENDING -> {
                add(row(14) {
                    addView(ProgressBar(context), dp(28), dp(28))
                    add(text("Sending…"), weight = 1f)
                })
                add(quiet("You can close this. It will finish in the background."))
            }
            Page.SENT -> add(text("Sent").apply {
                typeface = medium
                accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            })
            else -> {
                add(text(savedHere(1)))
                add(problem(problem))
            }
        }
    }) {
        if (page == Page.SAVED) add(row(12) {
            add(button("Connect again", disconnected) { problem = ""; show(Page.CONNECT) })
            add(Space(context), weight = 1f)
            add(button("Close", !disconnected) { finish() })
        })
    }
}
