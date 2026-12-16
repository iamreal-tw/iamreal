package tw.iamreal.app.faces

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FaceLinkTest {
    private val domain = "test-app.iamreal.tw"

    @Test
    fun `the canonical face page carries its code`() {
        assertEquals("black-bear", linkedFace("https://$domain/faces/black-bear", domain))
    }

    @Test
    fun `queries and fragments make a face link ineligible even when empty`() {
        val address = "https://$domain/faces/black-bear"
        for (suffix in listOf("?face=blue-magpie", "#account=alice", "?account=alice#preview", "?", "#")) {
            assertNull(address + suffix, linkedFace(address + suffix, domain))
        }
    }

    @Test
    fun `only a canonical face path on the app domain selects a face`() {
        for (address in listOf(
            "http://$domain/faces/black-bear",
            "https://$domain.example/faces/black-bear",
            "https://test.iamreal.tw/faces/black-bear",
            "https://$domain/other/faces/black-bear",
            "https://$domain/faces/black-bear/extra",
            "https://$domain/faces/%62lack-bear",
            "https://$domain/faces/Black-bear",
            "https://$domain/faces/-bear",
            "https://$domain/faces/black-bearss",
            "https://$domain/faces/@alice",
            "https://$domain/threads/alice?face=black-bear",
            "https://$domain/?face=black-bear&account=alice#faces/black-bear",
            "https://$domain/",
        )) assertNull(address, linkedFace(address, domain))
    }
}
