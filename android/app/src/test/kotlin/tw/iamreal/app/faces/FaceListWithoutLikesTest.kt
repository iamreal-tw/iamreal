package tw.iamreal.app.faces

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * `GET /api/v1/faces` with and without the fields the app never read (#913): `likes` of each face and of the answer. The
 * list the app reads from the two is the same, so the server may leave them out without a new app.
 */
class FaceListWithoutLikesTest {
    private fun face(code: String, name: String, likes: String) =
        """{"code":"$code","name":"$name","credit":"島民證明提供","credit_url":null,"thumbnail":"/face-img/$code.360.png"$likes,"designer":"official","series":"s-x3p8d0qa"}"""

    /** The answer as docs/api/card-proof.md gives it; `likes` true puts the two `likes` in. */
    private fun answer(likes: Boolean): ByteArray {
        val ofFace = if (likes) ""","likes":{"cards":412,"recent":128}""" else ""
        val ofAnswer = if (likes) ""","likes":{"date":"2026-12-10","days":30}""" else ""
        return """{"faces":[${face("black-bear", "台灣黑熊", ofFace)},${face("glass-white", "海棠花玻璃・白", ofFace)}],
           "series":[{"code":"s-x3p8d0qa","name":"海棠花玻璃","designer":"official"}],
           "categories":[{"code":"popular","name":"熱門","faces":["black-bear","glass-white"]},{"code":"animals","name":"台灣的動物","faces":["black-bear"]}],
           "row":["glass-white","black-bear"]$ofAnswer}""".toByteArray()
    }

    @Test
    fun `without likes the list is read, and is the list read with them`() {
        val without = FaceList.read(answer(likes = false))!!
        assertEquals(listOf("black-bear", "glass-white"), without.faces.map { it.code })
        assertEquals(Face("black-bear", "台灣黑熊", "島民證明提供", null, "/face-img/black-bear.360.png"), without.face("black-bear"))
        assertEquals(listOf("熱門", "台灣的動物"), without.categories.map { it.name })
        assertEquals(listOf("glass-white", "black-bear"), without.row.map { it.code })

        val with = FaceList.read(answer(likes = true))!!
        assertEquals(with.faces, without.faces)
        assertEquals(with.categories, without.categories)
        assertEquals(with.row, without.row)
    }
}
