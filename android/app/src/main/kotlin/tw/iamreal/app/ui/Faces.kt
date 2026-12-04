package tw.iamreal.app.ui

import android.graphics.BitmapFactory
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
        // The card of a card proof done just now is not of more than 90 days ago.
        val place = if (m.done == null && m.kept?.let { isStale(it.lastCardProof, taiwanToday()) } == true) CardPlace.STALE else CardPlace.RECENT
        if (bitmap != null) return InterimCard(bitmap, place, spoken)
        if (s.picked != null || s.chosen) {
            Box(Modifier.fillMaxWidth().aspectRatio(CardPlace.IMAGE_WIDTH / CardPlace.IMAGE_HEIGHT).background(Colours.soft, RoundedCornerShape(8.dp)).then(spoken))
            return
        }
    }
    KeptCard(m.copy, account(m), s.shown, told, "faces-card")
}

/**
 * The card while the server has not drawn it (#880): the face's [thumbnail], which has no words on it, at the [place] the
 * card has on the server's image, on white as there, so that nothing moves when that image comes. The words are the server's only.
 */
@Composable
private fun InterimCard(thumbnail: ImageBitmap, place: CardPlace, modifier: Modifier) {
    BoxWithConstraints(modifier.fillMaxWidth().aspectRatio(CardPlace.IMAGE_WIDTH / CardPlace.IMAGE_HEIGHT).background(Color.White)) {
        val pixel = maxWidth / CardPlace.IMAGE_WIDTH
        Image(
            thumbnail, null,
            Modifier.offset(pixel * place.x, pixel * place.y).size(pixel * place.width, pixel * place.height).clip(RoundedCornerShape(pixel * place.radius)),
            contentScale = ContentScale.FillBounds,
        )
    }
}

/**
 * 你的島民證明 (design/copy/card-proof.md, "你的島民證明和卡面"): the card, the line of its face's name and credit, the row
 * of faces and 看全部, 下一步. A face pressed is the one chosen (Model.pickFace); 下一步 waits until the server has it
 * (Model.facesNext). For a card that had an account before, 換一張卡面 in place of the row, and 完成 when nothing comes after (#1002).
 */
@Composable
internal fun YourProof(m: Model, outside: Outside) {
    val s = shown(m, m.faces ?: return)
    val d = m.done ?: return
    val v = yourProofView(m.copy, s, hadAccount = m.messages.hadAccount(d), ends = m.messages.ending(d) == Ending.FACES)
    val record = m.messages.done(d, m.single)
    // What the proof log recorded is not what step 5 said, or cannot be read: first of all, above the title. An update has no screen after this one.
    record.mismatch?.let { Problem(it, Modifier.testTag("done-mismatch")) }
    record.kindsUnreadable?.let { Body(it) }
    Title(v.title)
    FacesCard(m, s)
    Credit(v.credit, v.creditLinked, v.creditUrl, outside)
    v.notChanged?.let { Problem(it) }
    if (v.pick != null && v.all != null) {
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Subhead(v.pick, Modifier.weight(1f))
            Link(v.all, Modifier.testTag("faces-all"), size = 15.sp) { m.openFaces() }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            for (f in v.row) Tile(m, f, f.code == v.marked, modifier = Modifier.width(132.dp))
        }
    }
    v.change?.let { Button(it, Modifier.fillMaxWidth().padding(top = 8.dp).testTag("faces-change"), enabled = !m.facesBusy) { m.openFaces() } }
    v.unavailable?.let { Body(it) }
    v.failure?.let { Problem(it) }
    v.failureRequest?.let { Small(it) }
    // The other cards that declare the account: step 6's to say, where there is one.
    if (m.messages.ending(d) != Ending.HANG) for (note in record.notes) Small(note)
    Recorded(m.copy, d, record)
    Actions {
        Button(if (m.facesGoingOn) m.copy.say("common.working") else v.next, Modifier.testTag("faces-next"), primary = true, enabled = !m.facesBusy) { m.facesNext() }
    }
}

/**
 * The page of faces (#900, 5): the card fixed at the top, which a scroll of the list does not move, [PAGE_CARD] wide so
 * that the faces have most of the page, and no title: the card says what the page is; the categories, one line that
 * scrolls sideways, the first one open; the faces of the one open, two to a line; at the bottom 上一步 and the button that
 * changes the face, in one line, and above them only what stops it (Model.useFace). [top] stands above it on the home screen.
 */
@Composable
internal fun FacesPage(m: Model, outside: Outside, top: @Composable () -> Unit = {}) {
    val s = shown(m, m.faces ?: return)
    val v = facesPageView(m.copy, s, System.currentTimeMillis(), m.paused)
    var open by remember { mutableIntStateOf(0) }
    Column(Modifier.fillMaxSize().padding(horizontal = Type.gutter).padding(top = 12.dp, bottom = 12.dp).testTag("faces-page"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        top()
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Box(Modifier.width(PAGE_CARD)) { FacesCard(m, s) }
            Credit(v.credit, v.creditLinked, v.creditUrl, outside)
        }
        v.notChanged?.let { Problem(it) }
        v.unavailable?.let { Body(it) }
        val categories = v.categories
        if (categories.isNotEmpty()) {
            val at = open.coerceIn(0, categories.size - 1)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                categories.forEachIndexed { i, c ->
                    val chosen = i == at
                    Column(
                        Modifier.clickable(role = Role.Tab) { open = i }.padding(vertical = 6.dp).clearAndSetSemantics {
                            contentDescription = c.name
                            role = Role.Tab
                            selected = chosen
                            testTag = "faces-category-${c.code}"
                        },
                    ) {
                        BasicText(c.name, style = TextStyle(color = if (chosen) Colours.ink else Colours.mute, fontSize = 16.sp, fontWeight = if (chosen) Type.weightHeading else Type.weightBody))
                        Spacer(Modifier.height(4.dp))
                        Box(Modifier.height(2.dp).fillMaxWidth().background(if (chosen) Colours.ink else Colours.bg))
                    }
                }
            }
            LazyVerticalGrid(
                GridCells.Fixed(2),
                Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                items(categories[at].faces, key = { it.code }) { f -> Tile(m, f, f.code == v.marked, v.inUseLabel.takeIf { f.code == v.inUse }) }
            }
        } else {
            Spacer(Modifier.weight(1f))
        }
        // Too many people now: the card proof did not start, and the button stays to be pressed again (card-proof.md, step 1).
        if (m.startTurnedAway) Problem(m.copy.say("before.busy"))
        v.above?.let {
            val tag = Modifier.testTag("faces-above")
            if (v.aboveStops) Problem(it, tag) else Small(it, tag, colour = Colours.text)
        }
        v.aboveRequest?.let { Small(it) }
        // One line whatever their words: 上一步 as wide as its word, the other the rest.
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(v.back, Modifier.testTag("faces-back"), enabled = !m.facesBusy && !m.starting) { m.closeFaces() }
            Button(if (m.facesGoingOn) m.copy.say("common.working") else v.button, Modifier.weight(1f).testTag("faces-use"), primary = true, enabled = v.enabled && !m.facesBusy && !m.starting) { m.useFace(v.chooses) }
        }
    }
}

/** How wide the card is on the page of faces (#900, 5). */
private val PAGE_CARD = 240.dp

/** The line of name and credit under the card; the credit, when it has a link, is the link, opened in the browser (proof-page.md, 署名). */
@Composable
private fun Credit(text: String?, linked: String?, url: String?, outside: Outside) {
    text ?: return
    if (linked != null && url != null) LinkInSentence(text, linked, "faces-credit", small = true) { outside.open(url) }
    else Small(text, Modifier.testTag("faces-credit"))
}

/**
 * A face of the row or of the grid: its thumbnail, with a small [label] on it (使用中, on the page of faces), and its
 * name under it; the one shown on the card is framed. Pressed: Model.pickFace.
 */
@Composable
private fun Tile(m: Model, f: Face, marked: Boolean, label: String? = null, modifier: Modifier = Modifier) {
    LaunchedEffect(f.thumbnail) { m.thumbnail(f.thumbnail) }
    val png = m.thumbnails[f.thumbnail]
    val bitmap = remember(png) { png?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
    Column(
        modifier.clickable(role = Role.Button) { m.pickFace(f.code) }.clearAndSetSemantics {
            contentDescription = listOfNotNull(f.name, label).joinToString(", ")
            role = Role.Button
            selected = marked
            testTag = "face-${f.code}"
        },
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val shape = RoundedCornerShape(8.dp)
        val frame = if (marked) 3.dp else 1.dp
        Box(
            Modifier.fillMaxWidth().aspectRatio(360f / 227).background(Colours.soft, shape)
                .border(frame, if (marked) Colours.ink else Colours.line, shape).padding(frame),
        ) {
            if (bitmap != null) Image(bitmap, null, Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp - frame)), contentScale = ContentScale.Crop)
            label?.let {
                BasicText(
                    it,
                    Modifier.padding(6.dp).background(Colours.ink, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp),
                    style = TextStyle(color = Colours.bg, fontSize = Type.sizeSmall),
                )
            }
        }
        BasicText(f.name, style = TextStyle(color = Colours.text, fontSize = 14.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
