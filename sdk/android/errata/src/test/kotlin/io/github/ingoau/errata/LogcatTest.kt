package io.github.ingoau.errata

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LogcatTest {
    @Test
    fun `reads logcat's epoch format`() {
        val line = parseLogcat("         1766620800.042  4567  4589 W Kettle  : too hot: 104°C")!!
        assertEquals(1766620800042, line.time)
        assertEquals("warn", line.level)
        assertEquals("Kettle: too hot: 104°C", line.message)
    }

    @Test
    fun `keeps empty messages and skips dividers`() {
        assertEquals("a tag: ", parseLogcat("1766620800.042  4567  4589 F a tag   : ")!!.message)
        assertNull(parseLogcat("--------- beginning of main"))
    }
}
