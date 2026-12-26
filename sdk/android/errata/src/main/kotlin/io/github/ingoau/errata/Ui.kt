package io.github.ingoau.errata

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.graphics.drawable.StateListDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.TextView

/** The few pieces the form is made of. Plain views, so that apps don't get a UI library. */

internal fun Context.dp(value: Number) = (value.toFloat() * resources.displayMetrics.density).toInt()

internal val medium: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)

private fun Context.box(fill: Int, radius: Number = 10) = GradientDrawable().apply {
    setColor(fill)
    cornerRadius = dp(radius).toFloat()
}

private fun Context.outline(color: Int = R.color.errata_line, width: Number = 1, radius: Number = 10) =
    box(Color.TRANSPARENT, radius).apply { setStroke(dp(width), getColor(color)) }

private fun Context.ripple(content: GradientDrawable) = RippleDrawable(
    ColorStateList.valueOf(getColor(R.color.errata_graphite) and 0x33FFFFFF), content, box(Color.WHITE)
)

internal fun Context.column(gap: Number, build: LinearLayout.() -> Unit) = stack(gap, true, build)
internal fun Context.row(gap: Number, build: LinearLayout.() -> Unit) = stack(gap, false, build)

private fun Context.stack(gap: Number, vertical: Boolean, build: LinearLayout.() -> Unit) =
    LinearLayout(this).apply {
        orientation = if (vertical) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
        if (!vertical) gravity = Gravity.CENTER_VERTICAL
        showDividers = LinearLayout.SHOW_DIVIDER_MIDDLE
        dividerDrawable = GradientDrawable().apply { setSize(dp(gap), dp(gap)) }
        build()
    }

/** @param weight The share of leftover space it takes, or 0 to be as big as its content. */
internal fun <V : View> LinearLayout.add(view: V, wide: Boolean = true, weight: Float = 0f): V {
    val vertical = orientation == LinearLayout.VERTICAL
    val main = if (weight > 0) 0 else WRAP_CONTENT
    val params =
        if (vertical) LinearLayout.LayoutParams(if (wide) MATCH_PARENT else WRAP_CONTENT, main, weight)
        else LinearLayout.LayoutParams(main, WRAP_CONTENT, weight)
    addView(view, params)
    return view
}

internal fun Context.text(content: CharSequence, size: Float = 16f, color: Int = R.color.errata_ink) =
    TextView(this).apply {
        text = content
        textSize = size
        setTextColor(getColor(color))
        setLineSpacing(0f, 1.1f)
    }

internal fun Context.quiet(content: CharSequence) = text(content, 14f, R.color.errata_graphite)

internal fun Context.problem(content: CharSequence) = text(content, color = R.color.errata_red).apply {
    accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
}

/** Moves the space around a view's content out of the way, so that the content lines up. */
internal fun View.outdent(start: Number = 0, end: Number = 0) {
    val margins = layoutParams as ViewGroup.MarginLayoutParams
    margins.marginStart = -context.dp(start)
    margins.marginEnd = -context.dp(end)
}

/** Takes up no space while there is nothing to say. */
internal fun TextView.showText(content: String) {
    text = content
    visibility = if (content.isEmpty()) View.GONE else View.VISIBLE
}

internal fun Context.button(label: String, primary: Boolean = false, onClick: () -> Unit) =
    Button(this).apply {
        text = label
        textSize = 16f
        typeface = medium
        isAllCaps = false
        stateListAnimator = null
        minHeight = dp(48)
        minimumHeight = dp(48)
        setPadding(dp(18), 0, dp(18), 0)
        setTextColor(getColor(if (primary) R.color.errata_on_accent else R.color.errata_ink))
        background = ripple(if (primary) box(getColor(R.color.errata_accent)) else outline())
        setOnClickListener { onClick() }
    }

internal fun Context.iconButton(icon: Int, description: String, onClick: () -> Unit) =
    ImageButton(this).apply {
        setImageResource(icon)
        contentDescription = description
        background = ripple(box(Color.TRANSPARENT))
        setOnClickListener { onClick() }
    }

internal fun Context.link(label: String, description: String = label, onClick: () -> Unit) =
    text(label, 14f).apply {
        typeface = medium
        contentDescription = description
        gravity = Gravity.CENTER_VERTICAL
        minHeight = dp(48)
        setPadding(dp(8), 0, dp(8), 0)
        background = ripple(box(Color.TRANSPARENT))
        accessibilityDelegate = object : View.AccessibilityDelegate() {
            override fun onInitializeAccessibilityNodeInfo(
                host: View,
                info: AccessibilityNodeInfo,
            ) {
                super.onInitializeAccessibilityNodeInfo(host, info)
                info.className = Button::class.java.name
            }
        }
        setOnClickListener { onClick() }
    }

internal fun Context.field(hint: String) = EditText(this).apply {
    this.hint = hint
    textSize = 16f
    setTextColor(getColor(R.color.errata_ink))
    setHintTextColor(getColor(R.color.errata_graphite))
    setPadding(dp(14), dp(12), dp(14), dp(12))
    minimumHeight = dp(48)
    importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
    background = StateListDrawable().apply {
        addState(intArrayOf(android.R.attr.state_focused), outline(R.color.errata_ink, width = 2))
        addState(intArrayOf(), outline())
    }
}

internal fun Context.check(label: String, checked: Boolean, onChange: (Boolean) -> Unit) =
    CheckBox(this).apply {
        text = label
        textSize = 16f
        minHeight = dp(48)
        setTextColor(getColor(R.color.errata_ink))
        isChecked = checked
        setOnCheckedChangeListener { _, now -> onChange(now) }
    }

/** A row of options where one is always chosen. */
internal fun Context.segments(
    options: List<Pair<String, String>>,
    chosen: String,
    onChoose: (String) -> Unit,
) = RadioGroup(this).apply {
    orientation = LinearLayout.HORIZONTAL
    background = outline(radius = 12)
    setPadding(dp(3), dp(3), dp(3), dp(3))
    val states = arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf())
    for ((value, label) in options) {
        val option = RadioButton(context).apply {
            id = View.generateViewId()
            text = label
            textSize = 16f
            typeface = medium
            gravity = Gravity.CENTER
            buttonDrawable = null
            minHeight = dp(44)
            setTextColor(
                ColorStateList(
                    states,
                    intArrayOf(getColor(R.color.errata_ink), getColor(R.color.errata_graphite)),
                )
            )
            background = StateListDrawable().apply {
                addState(states[0], box(getColor(R.color.errata_raised), radius = 8))
                addState(states[1], ripple(box(Color.TRANSPARENT, radius = 8)))
            }
            tag = value
        }
        addView(option, RadioGroup.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (value == chosen) check(option.id)
    }
    setOnCheckedChangeListener { group, id -> onChoose(group.findViewById<View>(id).tag as String) }
}
