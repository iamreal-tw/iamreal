package tw.iamreal.app.faces

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate

/**
 * The list of faces as `GET /api/v1/faces` gives it (docs/api/card-proof.md): the categories as the server
 * orders them, a code the list does not have left out, a field the app does not use ignored.
 */
class FaceListTest {
    private fun face(code: String, name: String = code) =
        """{"code":"$code","name":"$name","credit":"島民證明提供","credit_url":null,"thumbnail":"/face-img/$code.360.png","votes":3}"""

    @Test
    fun `the categories in the server's order, each face with its name and credit`() {
        val list = FaceList.read(
            """{"faces":[${face("black-bear", "台灣黑熊")},${face("blue-magpie", "台灣藍鵲")},${face("glass-white", "海棠花玻璃・白")}],
               "categories":[{"code":"glass","name":"海棠花玻璃","faces":["glass-white"]},{"code":"animals","name":"台灣的動物","faces":["blue-magpie","black-bear"]}],
               "row":["glass-white","black-bear"],"popular":["black-bear"]}""".toByteArray(),
        )!!
        assertEquals(listOf("海棠花玻璃", "台灣的動物"), list.categories.map { it.name })
        assertEquals(listOf("blue-magpie", "black-bear"), list.categories[1].faces.map { it.code })
        val bear = list.categories[1].faces[1]
        assertEquals(Face("black-bear", "台灣黑熊", "島民證明提供", "/face-img/black-bear.360.png"), bear)
    }

    @Test
    fun `a code in a category that is not in faces is left out, and so is a category left empty`() {
        val list = FaceList.read(
            """{"faces":[${face("black-bear")}],
               "categories":[{"code":"glass","name":"海棠花玻璃","faces":["glass-white"]},{"code":"animals","name":"台灣的動物","faces":["gone","black-bear"]}]}""".toByteArray(),
        )!!
        assertEquals(listOf("台灣的動物"), list.categories.map { it.name })
        assertEquals(listOf("black-bear"), list.categories.single().faces.map { it.code })
    }

    @Test
    fun `paid faces carry a product and Taiwan sale date in the picker and home row`() {
        val paid = face("support-27").replace("}", ",\"product_id\":\"support.2027\",\"sale_end_date\":\"2027-12-31\"}")
        val list = FaceList.read(
            """{"faces":[${face("black-bear")},$paid],"categories":[{"code":"support","name":"支持島民證明","faces":["support-27"]}],"row":["black-bear","missing","support-27"]}""".toByteArray(),
        )!!
        assertNull(list.face("black-bear")!!.productId)
        assertEquals(listOf("black-bear", "support-27"), list.row.map { it.code })
        val supporter = list.categories.single().faces.single()
        assertEquals("support.2027", supporter.productId)
        assertEquals(LocalDate.of(2027, 12, 31), supporter.saleEndDate)
    }

    @Test
    fun `a face whose code or thumbnail is not in its format is left out`() {
        val list = FaceList.read(
            """{"faces":[{"code":"Bad Code","name":"x","credit":"y","credit_url":null,"thumbnail":"/face-img/a.png"},
                         {"code":"elsewhere","name":"x","credit":"y","credit_url":null,"thumbnail":"https://example.com/a.png"},
                         {"code":"blue-magpies","name":"x","credit":"y","credit_url":null,"thumbnail":"/face-img/a.png"},
                         {"code":"a-","name":"x","credit":"y","credit_url":null,"thumbnail":"/face-img/a.png"},
                         ${face("black-bear")}],
               "categories":[]}""".toByteArray(),
        )!!
        assertEquals(listOf("black-bear"), list.faces.map { it.code })
    }

    @Test
    fun `the designer page uses the public ID and older faces use the project page`() {
        val list = FaceList.read(
            """{"faces":[{"code":"a","name":"x","credit":"y","thumbnail":"/face-img/a.png"},
                         {"code":"b","name":"x","credit":"@alice","designer":"ds-7k2q9fm4","thumbnail":"/face-img/b.png"},
                         {"code":"c","name":"x","credit":"@alice","designer":"../bad","thumbnail":"/face-img/c.png"}],
               "categories":[]}""".toByteArray(),
        )!!
        assertEquals(listOf("official", "ds-7k2q9fm4", null), list.faces.map { it.designer })
    }

    @Test
    fun `an answer that cannot be read is no list`() {
        assertNull(FaceList.read("{}".toByteArray()))
        assertNull(FaceList.read("not json".toByteArray()))
    }
}
