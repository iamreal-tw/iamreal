package tw.iamreal.app.feedback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The row of screenshots chosen (design/copy/feedback.md, "選好的截圖"): a cell each in the order chosen, 處理中 until
 * it is made anew; a cell being made is one of the three, and has no 移除; one that cannot be attached goes.
 */
class CellsTest {
    /** What each cell shows, first to last: its picture, or 處理中. */
    private fun Cells<String>.shown() = cells.map { it.made ?: "處理中" }

    @Test
    fun `the cells are in the order chosen, each 處理中 until it is made`() {
        val c = Cells<String>().adding(listOf(1, 2))
        assertEquals(listOf("處理中", "處理中"), c.shown())
        assertEquals(listOf("處理中", "b"), c.made(2, "b").shown())
        assertEquals(listOf("a", "b"), c.made(2, "b").made(1, "a").shown())
    }

    @Test
    fun `a cell being made is one of the three`() {
        val none = Cells<String>()
        assertEquals(3, none.room)
        assertEquals(1, none.adding(listOf(1, 2)).room)
        assertEquals(0, none.adding(listOf(1, 2)).made(1, "a").adding(listOf(3)).room)
    }

    @Test
    fun `it is sent only when every cell is made, the pictures in the order chosen`() {
        val c = Cells<String>().adding(listOf(1, 2, 3)).made(3, "c").made(1, "a")
        assertFalse(c.ready)
        assertEquals(listOf("a", "c"), c.made)
        val all = c.made(2, "b")
        assertTrue(all.ready)
        assertEquals(listOf("a", "b", "c"), all.made)
        assertTrue(Cells<String>().ready)
    }

    @Test
    fun `one that cannot be attached goes, and those after it move up`() {
        val c = Cells<String>().adding(listOf(1, 2, 3)).made(1, "a").made(3, "c").made(2, null)
        assertEquals(listOf("a", "c"), c.shown())
        assertEquals(1, c.room)
    }

    @Test
    fun `移除 takes that one away, and those after it move up`() {
        val c = Cells<String>().adding(listOf(1, 2, 3)).made(1, "a").made(2, "b").made(3, "c")
        assertEquals(listOf("b", "c"), c.without(1).shown())
        assertEquals(listOf("a", "c"), c.without(2).shown())
        assertEquals(listOf("a"), c.without(2).without(3).shown())
    }

    @Test
    fun `a cell being made has no 移除`() {
        val c = Cells<String>().adding(listOf(1, 2)).made(1, "a")
        assertEquals(listOf("a", "處理中"), c.without(2).shown())
    }

    @Test
    fun `a picture made for no cell is not added`() {
        assertEquals(emptyList<String>(), Cells<String>().made(1, "a").shown())
        assertEquals(listOf("b"), Cells<String>().adding(listOf(1, 2)).made(1, "a").made(2, "b").without(1).made(1, "a").shown())
    }
}
