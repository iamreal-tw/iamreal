package tw.iamreal.app.feedback

/**
 * The row of screenshots chosen (design/copy/feedback.md, "選好的截圖"): a cell each, in the order chosen, its number its
 * place in the row. A cell is 處理中 until its picture is made anew ([made] null); it is one of the three all the same, and
 * has no 移除. One that cannot be attached goes, and so does one removed; those after it move up.
 */
class Cells<T>(val cells: List<Cell<T>> = emptyList()) {
    /** A cell: [id] to know it by while it is made, whatever its place; [made] its picture, or null while 處理中. */
    class Cell<T>(val id: Long, val made: T?)

    /** Cells of [ids], 處理中, after those there are. */
    fun adding(ids: List<Long>) = Cells(cells + ids.map { Cell<T>(it, null) })

    /** The cell of [id] made: its picture, or, for none ([made] null: not attached), the cell gone. */
    fun made(id: Long, made: T?) = Cells(if (made == null) cells.filter { it.id != id } else cells.map { if (it.id == id) Cell(id, made) else it })

    /** The cell of [id] removed (移除): only one that is made. */
    fun without(id: Long) = Cells(cells.filter { it.id != id || it.made == null })

    /** How many more can be chosen. */
    val room: Int get() = Feedback.SCREENSHOTS_MOST - cells.size

    /** No cell is 處理中: the feedback can be sent. */
    val ready: Boolean get() = cells.all { it.made != null }

    /** The pictures made, in the order chosen. */
    val made: List<T> get() = cells.mapNotNull { it.made }
}
