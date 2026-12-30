package io.github.ingoau.errata

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class DestinationTest {
    @Test fun requiresOriginalServerProjectAndUploader() {
        val saved = Destination("https://errata.example", "project", "user")
        assertEquals(saved, saved.copy())
        assertNotEquals(saved, saved.copy(server = "https://other.example"))
        assertNotEquals(saved, saved.copy(projectId = "other"))
        assertNotEquals(saved, saved.copy(userId = "other"))
    }
}
