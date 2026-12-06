package tw.iamreal.app.faces

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FaceLinkTest {
    private val domain = "test-app.iamreal.tw"

    @Test
    fun `the face page carries its code regardless of query and fragment`() {
        assertEquals(
            linkedFace("https://$domain/faces/black-bear", domain),
            linkedFace("https://$domain/faces/black-bear?account=alice&face=blue-magpie#account=alice", domain),
        )
        assertEquals("black-bear", linkedFace("https://$domain/faces/black-bear", domain))
        assertEquals("black-bear", linkedFace("https://$domain/faces/black-bear?account=%#%", domain))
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
