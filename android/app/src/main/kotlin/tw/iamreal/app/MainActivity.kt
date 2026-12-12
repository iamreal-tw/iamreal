package tw.iamreal.app

import android.Manifest
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.ComposeView
import kotlinx.coroutines.delay
import org.json.JSONObject
import androidx.activity.result.PickVisualMediaRequest
import tw.iamreal.app.core.DeviceCore
import tw.iamreal.app.core.androidProofBudget
import tw.iamreal.app.core.androidProofFiles
import tw.iamreal.app.backend.Backend
import tw.iamreal.app.faces.linkedFace
import tw.iamreal.app.feedback.Device
import tw.iamreal.app.feedback.Feedback
import tw.iamreal.app.feedback.Screenshots
import tw.iamreal.app.flow.CardProof
import tw.iamreal.app.flow.Counts
import tw.iamreal.app.flow.InterruptedProof
import tw.iamreal.app.flow.Platforms
import tw.iamreal.app.home.StoredProof
import tw.iamreal.app.ui.AccountsMode
import tw.iamreal.app.ui.FeedbackModel
import tw.iamreal.app.ui.FeedbackScreen
import tw.iamreal.app.reminder.Phone
import tw.iamreal.app.ui.CardProofScreens
import tw.iamreal.app.ui.Copy
import tw.iamreal.app.ui.Model
import tw.iamreal.app.ui.Outside
import tw.iamreal.app.ui.Pickers
import tw.iamreal.app.ui.ReminderModel
import tw.iamreal.app.ui.Screen
import tw.iamreal.app.ui.ScheduleScreen
import tw.iamreal.app.ui.SettingsScreen
import tw.iamreal.app.ui.KeptSettings
import tw.iamreal.app.ui.Splash
import tw.iamreal.app.ui.Step
import tw.iamreal.app.ui.versionWritten
import java.time.LocalDate
import java.time.LocalTime

/**
 * The app's one screen: the home screen, and the card proof from it step by
 * step (ui/), after the splash when the app starts (ui/Splash.kt). The state of a
 * card proof under way is in the process's memory only ([Model]): nothing
 * of it goes into the saved state of the activity or onto storage, so an
 * app the system ended starts at the home screen (issue #133).
 *
 * The island proof, the proof log and the help pages are not in the app: they
 * open in the browser.
 *
 * Besides it, the settings and the reminder's interval and time
 * ([ReminderModel]). What the app stores is the highest CRL numbers it used
 * ([StoredCrlNumbers]), the card proof device ID ([StoredDeviceId]), the
 * reminder's four things or the mark that it was asked about (reminder/), and the public content of the one
 * island proof the home screen shows (home/; ADR-0016).
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Nothing is restored: there is nothing saved.
        super.onCreate(null)
        // The screens draw under the system's bars, white as the pages, with dark icons whatever the system's own look.
        enableEdgeToEdge(SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT), SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT))
        val model = model(applicationContext)
        val reminder = reminder(applicationContext)
        // A card proof completed: the reminder that is on comes again from today.
        model.onDone = { done -> reminder.cardProofDone(done.validUntil.takeIf { done.accounts.isNotEmpty() }) }
        model.onForgotten = { reminder.forgetCertificate() }
        // The system forgets alarms when the app is stopped by force: set again whenever the app opens.
        Phone.reminders(applicationContext).rearm(Phone.now())
        val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val told = asked
            asked = null
            told?.invoke(granted && Phone.notificationsAllowed(this))
        }
        // Android 13 on asks the cardholder; before it the app may notify unless notifications were turned off for it.
        reminder.askPermission = { told ->
            if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                told(Phone.notificationsAllowed(this))
            } else {
                asked = told
                permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        val pickers = Pickers(
            day = { initial, range, picked ->
                DatePickerDialog(this, { _, y, m, d -> picked(LocalDate.of(y, m + 1, d)) }, initial.year, initial.monthValue - 1, initial.dayOfMonth).apply {
                    val zone = java.time.ZoneId.systemDefault()
                    datePicker.minDate = range.start.atStartOfDay(zone).toInstant().toEpochMilli()
                    datePicker.maxDate = range.endInclusive.atStartOfDay(zone).toInstant().toEpochMilli()
                }.show()
            },
            time = { initial, picked -> TimePickerDialog(this, { _, h, m -> picked(LocalTime.of(h, m)) }, initial.hour, initial.minute, false).show() },
        )
        // The feedback form (ui/Feedback.kt): opened from the settings and from a card proof that stopped, each time anew.
        val feedback = feedback(applicationContext)
        reminder.onFeedback = { requestId -> feedback.open(requestId) }
        reminder.onFeedbackClosed = { feedback.close() }
        model.onReport = { requestId -> reminder.openFeedback(requestId) }
        // The system's photo picker, pictures only, for as many as the form still takes; on a phone without it, the system's
        // own choice of files (ActivityResultContracts.PickVisualMedia). It hands the app the ones chosen, and no more.
        val picked = { uris: List<Uri> -> feedback.picked(uris) }
        val pickOne = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> picked(listOfNotNull(uri)) }
        val pickSome = (2..Feedback.SCREENSHOTS_MOST).associateWith { most -> registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(most), picked) }
        val pick = { most: Int ->
            val pictures = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
            try {
                if (most <= 1) pickOne.launch(pictures) else pickSome.getValue(minOf(most, Feedback.SCREENSHOTS_MOST)).launch(pictures)
            } catch (e: ActivityNotFoundException) {
                // Nothing on the phone to choose pictures with: the form goes on without them.
            }
        }
        val version = versionWritten(reminder.app, packageManager.getPackageInfo(packageName, 0).versionName ?: "", appBuildOf(this))
        // Not when the system makes the activity again (its process was ended in the background): the intent is the one it was first opened with.
        if (savedInstanceState == null) handle(intent)
        val outside = Outside(
            open = { address ->
                try {
                    // In the browser's own task, not on top of the card proof: coming back to the app finds the step as it was.
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                } catch (e: ActivityNotFoundException) {
                    // No app on the phone opens the address: the screen may have another to try.
                    false
                }
            },
            openDesigner = { address ->
                // A session extra, even null, asks the browser for a Custom Tab in this task.
                // The browser owns any browsing storage. Request an isolated tab when it supports one.
                val options = Bundle().apply {
                    putBinder("android.support.customtabs.extra.SESSION", null)
                    putBoolean("androidx.browser.customtabs.extra.ENABLE_EPHEMERAL_BROWSING", true)
                }
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address)).putExtras(options))
                } catch (_: ActivityNotFoundException) {
                    // There is no browser to show the designer's page.
                }
            },
            copy = { text -> (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("", text)) },
            share = { text ->
                // The system's share sheet with the text the screen gives; which app it goes to is the cardholder's to pick.
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                try {
                    // In a task of its own: the app's activity is singleTask (AndroidManifest.xml), and opening the app
                    // again would close what is above it in its task, a post being written in the app shared to.
                    startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: ActivityNotFoundException) {
                    // Nothing on the phone to share with: nothing to do here.
                }
            },
            nfcSettings = {
                // The system's page with the NFC switch; a phone without it, the page of the connections.
                for (page in listOf(Settings.ACTION_NFC_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)) {
                    try {
                        startActivity(Intent(page))
                        break
                    } catch (e: ActivityNotFoundException) {
                        // The next one.
                    }
                }
            },
        )
        val words = JSONObject(resources.openRawResource(R.raw.app_copy).use { String(it.readBytes(), Charsets.UTF_8) }).getJSONObject("splash")
        val serviceName = model.copy.say("common.service_name")
        setContentView(
            ComposeView(this).apply {
                setContent {
                    // The splash once, when the process starts: not when the app comes back to the screen.
                    var splash by remember { mutableStateOf(!splashShown) }
                    if (splash) {
                        Splash(words.getString("name"), words.getString("site"))
                        LaunchedEffect(Unit) {
                            delay(SPLASH_MS)
                            splashShown = true
                            splash = false
                        }
                    } else {
                        when (reminder.screen) {
                            Screen.CARD_PROOF -> CardProofScreens(model, reminder, outside)
                            Screen.SETTINGS -> SettingsScreen(
                                reminder, outside, version, model.site,
                                KeptSettings(
                                    model.kept?.let { if (it.redacted) "" else Platforms.handle(Platforms.THREADS.platform, it.account) },
                                    withdrawCard = model.copy.say("confirm.button_withdraw_all"),
                                    // The card proof from the home screen, for what was pressed.
                                    start = { purpose -> reminder.closeSettings(); model.start(purpose) },
                                    newCard = { reminder.closeSettings(); model.showNewCard() },
                                    forget = { model.forgetKept() },
                                ),
                            )
                            Screen.SCHEDULE -> ScheduleScreen(reminder, pickers, serviceName)
                            Screen.FEEDBACK -> FeedbackScreen(feedback, reminder.app.say("settings.back"), { reminder.closeFeedback() }, pick) {
                                outside.open("${model.site}/privacy#feedback")
                            }
                        }
                    }
                }
            },
        )
        // The system's back is the step's "上一步" where it has one; the first and the last screen leave the app.
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (reminder.back()) return
                    if (model.panel != null) return model.cancelTap()
                    if (model.supportOpen) return model.closeSupport()
                    when (model.step) {
                        // Step 6 shown from the home screen goes back to it; the home screen itself leaves the app.
                        Step.HOME -> if (model.facesPage) model.closeFaces() else if (model.hangFromHome) model.backFromHangFromHome() else finish()
                        // The record is sent: no way back from what comes after it.
                        Step.RECORDED, Step.FACES, Step.HANG, Step.WITHDRAWN -> finish()
                        // The first screen of its card proof, or not one yet.
                        Step.CARD, Step.NEW_CARD, Step.ANOTHER_CARD, Step.REDACTED -> model.cancel()
                        Step.READ -> model.backFromRead()
                        Step.PIN -> model.backFromPin()
                        Step.CONFIRM -> model.backToAccounts()
                        // The whole step 6 shown from step 4's 今天已經到了一天的上限: back to it, as its 上一步. Otherwise no way back
                        // but "取消" (or 回到開頭 on that screen).
                        // The account typed before the PIN is the first screen: back to the home screen.
                        Step.ACCOUNTS -> if (model.hangFromLimit) model.backFromHangFromLimit() else if (model.accountsMode == AccountsMode.BEFORE) model.backFromBefore()
                        Step.PROGRESS -> {}
                    }
                }
            },
        )
    }

    override fun onResume() {
        super.onResume()
        // A card is read only while the app is in front.
        wiring(applicationContext).front?.resumed(this)
        val model = model(applicationContext)
        // The timer of the signatures' 5 minutes may not have run while the app was away.
        model.checkIdle()
        // NFC may have been turned on, or off, meanwhile.
        model.checkNfc()
        // The maintainer may have stopped card proofs, or resumed them, meanwhile.
        model.checkConfig()
        if (model.supportOpen || model.facesPage || model.step == Step.FACES) model.refreshPurchases()
        // "一週後再提醒我" on the notification may have changed the reminder meanwhile.
        reminder(applicationContext).refresh()
    }

    /** The shade of the notifications closed, where "一週後再提醒我" may have been pressed: the app was in front all along. */
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus) return
        reminder(applicationContext).refresh()
        // NFC can be turned on and off in the shade too.
        model(applicationContext).checkNfc()
    }

    override fun onPause() {
        wiring(applicationContext).front?.paused(this)
        super.onPause()
    }

    /**
     * The app's screen is not seen any more: another app, the home screen, the system's settings, or the phone locked. Not the notifications'
     * shade, a permission's dialog, or another app beside it (android/README.md); nor the activity made again for another configuration.
     */
    override fun onStop() {
        if (!isChangingConfigurations) model(applicationContext).left()
        super.onStop()
    }

    override fun onDestroy() {
        // Left (the system's back on the first or the last screen), not turned: the model outlives the activity in this
        // process, but the attempt ID of a card proof that was done goes with the app (spec/counts.md, ADR-0039).
        if (isFinishing) model(applicationContext).leftApp()
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    /**
     * Opened from the reminder's notification: the home screen says so. A card proof under way is left as it is; from
     * the screens after the submission, and from step 6 or the page of faces opened on the home screen, back to the home screen. Another app could open the app the same way: all it gets is that sentence.
     *
     * An app-domain face link opens the picker at that face (#1058). Other paths open as from the home screen.
     */
    private fun handle(intent: Intent?) {
        if (intent == null) return
        // Opened again from the list of recent apps: the system hands back the intent the task began with.
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        if (!intent.getBooleanExtra(Phone.FROM_REMINDER, false)) {
            if (reminder(applicationContext).screen == Screen.CARD_PROOF) {
                linkedFace(intent)?.let { model(applicationContext).openLinkedFace(it) }
            }
            return
        }
        intent.removeExtra(Phone.FROM_REMINDER)
        val model = model(applicationContext)
        reminder(applicationContext).openedFromNotification()
        model.closeSupport()
        // As their last button does: a withdrawal is told above the home screen.
        model.finishForReminder()
        if (model.hangFromHome) model.backFromHangFromHome()
        if (model.facesPage && model.step == Step.HOME) model.closeFaces()
    }

    /** Told whether the app may notify, once the system has asked: the one waiting for it. */
    private var asked: ((Boolean) -> Unit)? = null

    override fun onSaveInstanceState(outState: Bundle) {
        // Nothing of a card proof goes into the system's saved state.
        super.onSaveInstanceState(Bundle())
    }

    companion object {
        private var wiring: Wiring? = null
        private var model: Model? = null
        private var reminder: ReminderModel? = null

        /** The splash was shown in this process. */
        private var splashShown = false

        /** How long the splash stays: long enough to read the name and the site. */
        private const val SPLASH_MS = 1_200L

        /** What this process's card proof is wired to (Target.kt of the build). */
        private fun wiring(context: Context): Wiring = wiring ?: Target.wiring(context).also { wiring = it }

        /** The one card proof of this process. */
        private fun model(context: Context): Model = model ?: Model(
            wiring(context),
            proofFiles = { issuer -> androidProofFiles(context, issuer) },
            proofBudget = { androidProofBudget(context) },
            crlNumbers = StoredCrlNumbers(context),
            copy = Copy(context.resources.openRawResource(R.raw.card_proof_copy).use { String(it.readBytes(), Charsets.UTF_8) }),
            hangMotion = { context.resources.openRawResource(R.raw.hang_motion).use { String(it.readBytes(), Charsets.UTF_8) } },
            senseMotion = { context.resources.openRawResource(R.raw.sense_motion).use { String(it.readBytes(), Charsets.UTF_8) } },
            deviceIdStore = StoredDeviceId(context),
            appVersion = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "",
            keptStorage = StoredProof(context),
            interruptedProof = InterruptedProof(context.noBackupFilesDir),
        ).also {
            DeviceCore.cleanProofCache(context.cacheDir)
            model = it
        }

        private var feedback: FeedbackModel? = null

        /**
         * The feedback form of this process: to the build's site, with the same values of the phone as the counts
         * (spec/counts.md), and nothing that identifies a card proof.
         */
        private fun feedback(context: Context): FeedbackModel = feedback ?: FeedbackModel(
            Phone.words(context),
            Device(
                "android",
                context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "",
                appBuildOf(context).toString(),
                Build.VERSION.RELEASE ?: "",
                Build.MODEL ?: "",
            ),
            send = Backend(wiring(context).site, wiring(context).data)::feedback,
            make = { uri -> Screenshots.make(context.contentResolver, uri) },
            // As many pixels as a third of the screen's width, at least as many as a cell has: drawn for the screen's density.
            thumbnail = { shot -> Screenshots.thumbnail(shot, context.resources.displayMetrics.widthPixels / Feedback.SCREENSHOTS_MOST)?.asImageBitmap() },
            boundary = {
                val bytes = ByteArray(16).also { java.security.SecureRandom().nextBytes(it) }
                "iamreal-" + bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }
            },
        ).also { feedback = it }

        /** The reminder as the screens show it, for this process. */
        private fun reminder(context: Context): ReminderModel = reminder ?: ReminderModel(
            Phone.reminders(context),
            Phone.words(context),
            today = Phone::today,
            now = Phone::now,
        ).also { reminder = it }
    }
}

/**
 * Per issuer key, the highest CRL number the phone has used
 * (spec/device-checks.md), in the app's own preferences. A CRL number is
 * public; no certificate, signature, PIN, scoped ID or account is ever
 * stored.
 */
private class StoredCrlNumbers(context: Context) : CardProof.CrlNumbers {
    private val preferences = context.getSharedPreferences("highest_crl_number", Context.MODE_PRIVATE)

    override fun get(issuer: String): String? = preferences.getString(issuer, null)?.takeIf { n -> n.isNotEmpty() && n.all { it in '0'..'9' } }

    override fun set(issuer: String, number: String) {
        preferences.edit().putString(issuer, number).apply()
    }
}

/**
 * The card proof device ID and the date it was made on (flow/Counts.kt; ADR-0039), in the app's own preferences: 16
 * random bytes, replaced 31 days after they were made, the old ones not kept. Nothing of the app goes into a backup
 * (AndroidManifest.xml).
 */
private class StoredDeviceId(context: Context) : Counts.Store {
    private val preferences = context.getSharedPreferences("card_proof_device_id", Context.MODE_PRIVATE)

    override fun get(): String? = preferences.getString(KEY, null)

    override fun set(value: String) {
        // In place of the old one: the old one is kept nowhere.
        preferences.edit().putString(KEY, value).apply()
    }

    private companion object {
        const val KEY = "id"
    }
}
