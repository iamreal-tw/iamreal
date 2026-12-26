package tw.iamreal.app.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import tw.iamreal.app.faces.Face
import tw.iamreal.app.faces.FacesState
import tw.iamreal.app.flow.Platforms


/**
 * What the two screens show of [s]: the face and the image of the card the phone keeps, while the choosing does not know
 * them yet (right after a card proof, the phone asks the server for them; ui/Model.kt, keep).
 */
private fun shown(m: Model, s: FacesState): FacesState {
    val k = m.kept?.takeIf { it.shortId == m.facesShortId }
    // Once a face was chosen here, the image the phone has is of the face before it until that one is kept (KeptProofs.chose).
    return s.copy(face = s.face ?: k?.face, image = s.image ?: if (s.chosen && k?.face?.code != s.face?.code) null else k?.let { m.keptImage })
}

/** The account the card declares on Threads, for the card drawn until its image comes. */
private fun account(m: Model): String = m.done?.accounts?.firstOrNull { it.first == Platforms.THREADS.platform }?.second ?: m.kept?.account ?: ""

/**
 * The card shown: the preview of the face picked or chosen, else the card as it is; until its image comes, and when it
 * does not, the face's thumbnail in its place ([InterimCard]), without one an empty place.
 */
@Composable
private fun FacesCard(m: Model, s: FacesState) {
    if (m.kept?.hiddenBy != null && m.kept?.shortId == m.facesShortId) {
        return Body(m.copy.say("done.proof"))
    }
    val handle = Platforms.handle(Platforms.THREADS.platform, account(m))
    // The card of this card proof, else the one the phone keeps: its ordinal and day are told with the sentence (#923).
    val (ordinal, date) = m.done?.let { it.answer.ordinal to it.date } ?: (m.kept?.ordinal to m.kept?.lastCardProof?.toString())
    val told = date?.let { Messages.cardTold(m.copy, Platforms.THREADS.name, handle, ordinal, it) } ?: handle
    // Told the same while the card's image has not come: the thumbnail and the empty place have no words.
    val spoken = Modifier.testTag("faces-card").semantics { contentDescription = told }
    if (s.shown == null) {
        val thumbnail = (s.picked ?: s.face?.code)?.let { s.list?.face(it) }?.thumbnail
        LaunchedEffect(thumbnail) { thumbnail?.let { m.thumbnail(it) } }
        val png = m.thumbnails[thumbnail]
        val bitmap = remember(png) { png?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
        if (bitmap != null) return InterimCard(bitmap, spoken)
        if (s.picked != null || s.chosen) {
            Box(Modifier.fillMaxWidth().aspectRatio(CARD_IN_IMAGE.width / CARD_IN_IMAGE.height).background(Colours.soft, RoundedCornerShape(8.dp)).then(spoken))
            return
        }
    }
    val png = s.shown
    val picture = remember(png) { png?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    KeptCard(m.copy, account(m), picture, told, "faces-card")
}

/**
 * The card while the server has not drawn it (#880): the face's [thumbnail], which has no words on it, where the card is, so that
 * nothing moves when the server's image comes. The words are the server's only.
 */
@Composable
private fun InterimCard(thumbnail: ImageBitmap, modifier: Modifier) =
    BoxWithConstraints(modifier.fillMaxWidth().aspectRatio(CARD_IN_IMAGE.width / CARD_IN_IMAGE.height)) {
        Image(thumbnail, null, Modifier.fillMaxSize().clip(RoundedCornerShape(maxWidth * CARD_CORNER)), contentScale = ContentScale.FillBounds)
    }

/**
 * The page of faces (#900, 5), and 選一張卡面 of a first island proof: the card fixed at the top, which a scroll of the list does not
 * move; the categories, one line that scrolls sideways, the first one open; the faces of the one open, two to a line, slid sideways to
 * the next category; at the bottom 上一步 and the button that changes the face, in one line, and above them only what stops it
 * (Model.useFace). [top] stands above it on the home screen.
 */
@Composable
internal fun FacesPage(m: Model, outside: Outside, top: @Composable () -> Unit = {}) {
    val s = shown(m, m.faces ?: return)
    val first = m.step == Step.FACES
    val v = if (first) firstFaceView(m.copy, s) else facesPageView(m.copy, s, System.currentTimeMillis(), m.pauseReason)
    val across = rememberCoroutineScope()
    // What the card and the list have together, whatever each has of it.
    var page by remember { mutableIntStateOf(0) }
    var card by remember { mutableIntStateOf(0) }
    var list by remember { mutableIntStateOf(0) }
    val cardWidth = with(LocalDensity.current) {
        if (list == 0 && card == 0) PAGE_CARD
        else pageCard((card + list).toDp(), listHeight(page.toDp(), NAME.toDp()), keepPreviewLegible = first && fontScale > 1f)
    }
    Column(Modifier.onSizeChanged { page = it.width }.fillMaxSize().padding(top = 12.dp, bottom = 12.dp).testTag("faces-page"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = Type.gutter), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            top()
            // The title and the step on one line: the faces have the room.
            v.title?.let { title ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Stress(title, Modifier.weight(1f).testTag("faces-title"))
                    m.place?.let { Small(m.copy.say("common.step", "step" to it.step, "steps" to it.steps)) }
                }
            }
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Box(Modifier.width(cardWidth).onSizeChanged { card = it.height }) { FacesCard(m, s) }
                Credit(v.credit, v.creditLinked, v.designerPath) { path -> outside.openDesigner(m.site + path) }
                v.designerNotice?.let { Small(it, Modifier.testTag("faces-designer-notice")) }
            }
            v.unavailable?.let { Body(it) }
            v.currentStopped?.let { Small(it, Modifier.testTag("faces-current-stopped")) }
        }
        val categories = v.categories
        if (categories.isNotEmpty()) {
            val pages = rememberPagerState { categories.size }
            val tabs = rememberLazyListState()
            val link = m.facesLink
            val categoryOfLink = link?.let { target ->
                categories.indexOfFirst { category -> category.faces.any { it.code == target.code } }
            } ?: -1
            var shownLink by rememberSaveable { mutableIntStateOf(0) }
            var browsed by rememberSaveable { mutableStateOf(false) }
            val dragging by pages.interactionSource.collectIsDraggedAsState()
            LaunchedEffect(dragging) { if (dragging) browsed = true }
            // The limited faces may come before the list: the first category is open all the same, unless another was gone to.
            LaunchedEffect(categories.first().code) {
                if (categoryOfLink < 0 && !browsed && s.picked == null) {
                    pages.scrollToPage(0)
                    tabs.scrollToItem(0)
                }
            }
            LaunchedEffect(link, categoryOfLink) {
                if (link != null && link.request != shownLink && categoryOfLink >= 0) {
                    pages.scrollToPage(categoryOfLink)
                    tabs.scrollToItem(categoryOfLink)
                    shownLink = link.request
                }
            }
            // Chosen by sliding the faces, it may be out of sight.
            LaunchedEffect(pages.currentPage) { tabs.animateScrollToItem(pages.currentPage) }
            LazyRow(
                Modifier.fillMaxWidth().bottomLine(Colours.line, 1.dp),
                tabs,
                // The names, not the room beside them, start at the gutter.
                contentPadding = PaddingValues(horizontal = Type.gutter - TAB_SIDE),
                horizontalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                itemsIndexed(categories, key = { _, c -> c.code }) { i, c ->
                    val chosen = i == pages.currentPage
                    Box(
                        Modifier.heightIn(min = Type.minTarget).widthIn(min = Type.minTarget).clickable(interactionSource = null, indication = null, role = Role.Tab) {
                                browsed = true
                                across.launch { pages.animateScrollToPage(i) }
                            }.clearAndSetSemantics {
                            contentDescription = c.name
                            role = Role.Tab
                            selected = chosen
                            testTag = "faces-category-${c.code}"
                        }.then(if (chosen) Modifier.bottomLine(Colours.you, 3.dp) else Modifier).padding(horizontal = TAB_SIDE, vertical = 6.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        BasicText(c.name, style = TextStyle(color = if (chosen) Colours.you else Colours.ink, fontSize = Type.sizeBody, fontWeight = if (chosen) Type.weightHeading else Type.weightBody))
                    }
                }
            }
            HorizontalPager(pages, Modifier.weight(1f).fillMaxWidth().onSizeChanged { list = it.height }, key = { categories[it].code }) { page ->
                val grid = rememberLazyGridState()
                var scrolledLink by rememberSaveable { mutableIntStateOf(0) }
                LaunchedEffect(link, categoryOfLink, page) {
                    if (link != null && link.request != scrolledLink && page == categoryOfLink) {
                        grid.scrollToItem(categories[page].faces.indexOfFirst { it.code == link.code })
                        scrolledLink = link.request
                    }
                }
                LazyVerticalGrid(
                    GridCells.Fixed(2),
                    Modifier.fillMaxSize(),
                    state = grid,
                    // The pictures, not the room for the frame around them, stand at the gutter and 10 dp apart.
                    contentPadding = PaddingValues(start = Type.gutter - FRAME_ROOM, end = Type.gutter - FRAME_ROOM, bottom = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp - FRAME_ROOM * 2),
                    verticalArrangement = Arrangement.spacedBy(10.dp - FRAME_ROOM),
                ) {
                    items(categories[page].faces, key = { it.code }) { f -> Tile(m, f, f.code == v.marked, v.inUseLabel.takeIf { f.code == v.inUse }, v.badges[f.code]) }
                }
            }
        } else {
            // Its place, so that the card is as wide as it will be with the list.
            Spacer(Modifier.weight(1f).onSizeChanged { list = it.height })
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = Type.gutter), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            // Too many people now: the card proof did not start, and the button stays to be pressed again (card-proof.md, step 1).
            if (m.startTurnedAway) Problem(m.copy.say("before.busy"))
            v.stops?.let { Problem(it, Modifier.testTag("faces-above")) }
            v.stopsRequest?.let { Small(it) }
            // One line whatever their words: 上一步 as wide as its word, the other the rest.
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                v.back?.let { Button(it, Modifier.testTag("faces-back"), enabled = !m.facesBusy && !m.starting) { m.closeFaces() } }
                Button(if (m.facesGoingOn) m.copy.say("common.working") else v.button, Modifier.weight(1f).testTag("faces-use"), primary = true, enabled = v.enabled && !m.facesBusy && !m.starting) {
                    if (first) m.useFirstFace() else m.useFace(v.chooses)
                }
            }
        }
    }
}

/** How wide the card is on the page of faces (#900, 5), where the list under it has its least height all the same. */
private val PAGE_CARD = 300.dp

/** The name under a face, as high as its line. */
private val NAME = 18.sp

/** A line drawn along the bottom, which takes no room of its own. */
private fun Modifier.bottomLine(colour: Color, height: Dp) = drawBehind {
    drawRect(colour, Offset(0f, size.height - height.toPx()), Size(size.width, height.toPx()))
}

/** The room on each side of a category's name, which its underline takes too. */
private val TAB_SIDE = 6.dp

/** The frame of the face shown on the card, and the white between it and the picture. */
private val FRAME = 2.dp
private val FRAME_ROOM = FRAME * 2

/** The least height of the list on a page [width] wide: a line of faces and half of the next. */
internal fun listHeight(width: Dp, name: Dp): Dp {
    val tile = (width - Type.gutter * 2 - 10.dp) / 2 * 227f / 360f
    return FRAME_ROOM + tile + 6.dp + name + 10.dp + tile / 2
}

/**
 * How wide the card is when it and the list share [room]. With enlarged text on the first picker,
 * the preview can use some of the list's preferred [least] height, leaving a touch target to scroll.
 */
internal fun pageCard(room: Dp, least: Dp, keepPreviewLegible: Boolean = false): Dp {
    val aspect = CARD_IN_IMAGE.width / CARD_IN_IMAGE.height
    val minimum = if (keepPreviewLegible) {
        ((room - Type.minTarget) * aspect).coerceIn(80.dp, 160.dp)
    } else {
        80.dp
    }
    return ((room - least) * aspect).coerceIn(minimum, PAGE_CARD)
}

/** The line of name and credit under the card; the credit itself opens its link. */
@Composable
private fun Credit(text: String?, linked: String?, url: String?, open: (String) -> Unit) {
    text ?: return
    if (linked != null && url != null) LinkInSentence(text, linked, "faces-credit", small = true) { open(url) }
    else Small(text, Modifier.testTag("faces-credit"))
}

/**
 * A face of the grid: its thumbnail, with a small [label] on it (使用中, on the page of faces), and its
 * name under it; the one shown on the card is framed, in room every face has, so that nothing moves. Pressed: Model.pickFace.
 */
@Composable
private fun Tile(m: Model, f: Face, marked: Boolean, label: String? = null, badge: String? = null, modifier: Modifier = Modifier) {
    LaunchedEffect(f.thumbnail) { m.thumbnail(f.thumbnail) }
    val png = m.thumbnails[f.thumbnail]
    val bitmap = remember(png) { png?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    Column(
        modifier.clickable(role = Role.Button) { m.pickFace(f.code) }.clearAndSetSemantics {
            contentDescription = listOfNotNull(f.name, badge, label).joinToString(", ")
            role = Role.Button
            selected = marked
            testTag = "face-${f.code}"
        },
    ) {
        val shape = RoundedCornerShape(8.dp)
        Box(
            Modifier.fillMaxWidth()
                .then(if (marked) Modifier.border(FRAME, Colours.you, RoundedCornerShape(8.dp + FRAME_ROOM)) else Modifier)
                .padding(FRAME_ROOM).aspectRatio(360f / 227).background(Colours.soft, shape).border(1.dp, Colours.line, shape).padding(1.dp),
        ) {
            if (bitmap != null) Image(bitmap, null, Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp - 1.dp)), contentScale = ContentScale.Crop)
            label?.let {
                BasicText(
                    it,
                    Modifier.padding(6.dp).background(Colours.bg, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp),
                    style = TextStyle(color = Colours.ink, fontSize = Type.sizeSmall),
                )
            }
        }
        Column(Modifier.padding(start = FRAME_ROOM, top = 6.dp - FRAME_ROOM, end = FRAME_ROOM), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            BasicText(f.name, style = TextStyle(color = Colours.text, fontSize = 14.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            // A limited face: up to which ordinal (#1918).
            badge?.let { Small(it) }
        }
    }
}
