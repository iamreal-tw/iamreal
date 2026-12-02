package tw.iamreal.app.faces

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The list of faces as `GET /api/v1/faces` gives it (docs/api/card-proof.md): the row and the categories as the server
 * orders them, a code the list does not have left out, a field the app does not know ignored.
 */
class FaceListTest {
    private fun face(code: String, name: String = code) =
        """{"code":"$code","name":"$name","credit":"島民證明提供","credit_url":null,"thumbnail":"/face-img/$code.360.png","votes":3}"""

    @Test
    fun `the row and the categories in the server's order, each face with its name and credit`() {
        val list = FaceList.read(
            """{"faces":[${face("black-bear", "台灣黑熊")},${face("blue-magpie", "台灣藍鵲")},${face("glass-white", "海棠花玻璃・白")}],
               "categories":[{"code":"glass","name":"海棠花玻璃","faces":["glass-white"]},{"code":"animals","name":"台灣的動物","faces":["blue-magpie","black-bear"]}],
               "row":["glass-white","black-bear"],"popular":["black-bear"]}""".toByteArray(),
        )!!
        assertEquals(listOf("glass-white", "black-bear"), list.row.map { it.code })
        assertEquals(listOf("海棠花玻璃", "台灣的動物"), list.categories.map { it.name })
        assertEquals(listOf("blue-magpie", "black-bear"), list.categories[1].faces.map { it.code })
        val bear = list.categories[1].faces[1]
        assertEquals(Face("black-bear", "台灣黑熊", "島民證明提供", null, "/face-img/black-bear.360.png"), bear)
    }

    @Test
    fun `a code in the row or a category that is not in faces is left out, and so is a category left empty`() {
        val list = FaceList.read(
            """{"faces":[${face("black-bear")}],
               "categories":[{"code":"glass","name":"海棠花玻璃","faces":["glass-white"]},{"code":"animals","name":"台灣的動物","faces":["gone","black-bear"]}],
               "row":["gone","black-bear"]}""".toByteArray(),
        )!!
        assertEquals(listOf("black-bear"), list.row.map { it.code })
        assertEquals(listOf("台灣的動物"), list.categories.map { it.name })
        assertEquals(listOf("black-bear"), list.categories.single().faces.map { it.code })
    }

    @Test
    fun `a face whose code or thumbnail is not in its format is left out`() {
        val list = FaceList.read(
            """{"faces":[{"code":"Bad Code","name":"x","credit":"y","credit_url":null,"thumbnail":"/face-img/a.png"},
                         {"code":"elsewhere","name":"x","credit":"y","credit_url":null,"thumbnail":"https://example.com/a.png"},
                         {"code":"blue-magpies","name":"x","credit":"y","credit_url":null,"thumbnail":"/face-img/a.png"},
                         {"code":"a-","name":"x","credit":"y","credit_url":null,"thumbnail":"/face-img/a.png"},
                         ${face("black-bear")}],
               "categories":[],"row":["Bad Code","elsewhere","blue-magpies","a-","black-bear"]}""".toByteArray(),
        )!!
        assertEquals(listOf("black-bear"), list.row.map { it.code })
    }

    @Test
    fun `a credit_url that is not https is not a link`() {
        val list = FaceList.read(
            """{"faces":[{"code":"a","name":"x","credit":"y","credit_url":"javascript:alert(1)","thumbnail":"/face-img/a.png"},
                         {"code":"b","name":"x","credit":"y","credit_url":"https://example.com/b","thumbnail":"/face-img/b.png"}],
               "categories":[],"row":["a","b"]}""".toByteArray(),
        )!!
        assertEquals(listOf(null, "https://example.com/b"), list.row.map { it.creditUrl })
    }

    @Test
    fun `an answer that cannot be read is no list`() {
        assertNull(FaceList.read("{}".toByteArray()))
        assertNull(FaceList.read("not json".toByteArray()))
    }
}
