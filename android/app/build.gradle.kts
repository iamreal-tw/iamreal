// The app, as its three apps (README.md, ADR-0036). What this file decides: the identifiers, the build
// numbers, the one Android version the app is built for, how the native library and the bundled files get
// into the installer, and the checks of what was built.
import com.android.build.api.artifact.SingleArtifact
import com.android.build.api.artifact.ScopedArtifact
import com.android.build.api.variant.ScopedArtifacts
import org.gradle.api.artifacts.component.ModuleComponentIdentifier
import org.objectweb.asm.ClassReader
import org.objectweb.asm.ClassVisitor
import org.objectweb.asm.Handle
import org.objectweb.asm.MethodVisitor
import org.objectweb.asm.Opcodes
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.DigestInputStream
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import javax.inject.Inject
import javax.xml.parsers.DocumentBuilderFactory

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The lowest Android the app runs on: API 29 (Android 10).
val minApi = 29
val circuitManifest = rootProject.file("../circuits/card-proof/artifacts.sha256")
val cardProofBuild = providers.environmentVariable("IAMREAL_CARD_PROOF_BUILD")
    .map(rootProject::file).orElse(rootProject.layout.buildDirectory.dir("card-proof").map { it.asFile })
// The build type of the emulator test (README.md, "模擬器上過一次卡"): a fake card, the library of the
// tests, a server on this machine. It is installed next to the app under its own identifier and goes nowhere.
val fakeBuild = "fake"
// The build type of the test app (ADR-0036, GLOSSARY.md "測試 app"): a release build that always talks to the
// test site. Not named "test…": AGP takes no build type whose name starts with "test".
val testAppBuild = "trial"
// The identifier each build type must come out with (ADR-0036): release is the production app, trial the
// test app, debug the development build; a phone can have the three side by side. checkManifest holds each
// build to it.
val ids = mapOf("release" to "tw.iamreal.app", testAppBuild to "tw.iamreal.app.test", "debug" to "tw.iamreal.app.dev", fakeBuild to "tw.iamreal.app.dev.fake")
// The build types that talk to the test site and sign for the test log, and name nothing of production
// (ADR-0036; checkApk, BuildTest): the test app and the development build, always. The production app
// ("release") is not here: it talks to the production site and names nothing of the test site.
val onTestSite = setOf(testAppBuild, "debug", fakeBuild)
// The build numbers (versionCode) each build type may have (ADR-0036, "測試網站的最低版本"; README.md,
// "build 號碼"): the production app's are below 1,000,000, the test app's from 1,000,000 to below 2,000,000,
// the development build's is 2,000,000. On launch day the test site's minimum version goes to 1,000,000 and
// stops only the production app's builds from before launch. checkManifest holds each build to its range.
val buildNumbers = mapOf("release" to 1..999_999, testAppBuild to 1_000_000..1_999_999, "debug" to 2_000_000..2_000_000, fakeBuild to 2_000_000..2_000_000)
// The app domain each build type opens for (ADR-0036, "三種 app"; README.md, "app 網域"): the site's
// the app talks to, so the production app the production site's and the test app the test site's; the
// development build none, so no debug key's fingerprint is published. The two that have one take
// src/app-domain/AndroidManifest.xml (sourceSets, below), whole host, any path, https only, with this
// host; checkManifest holds every build type's merged manifest to this map.
val appDomains = mapOf("release" to "app.iamreal.tw", testAppBuild to "test-app.iamreal.tw")
// The build types whose build number is fixed, the one of their range, and that take no Gradle property.
val fixedBuildNumber = setOf("debug", fakeBuild)
// The build number of a build: the two uploads give theirs (upload-android.yml, upload-android-test.yml:
// android-version.sh) as the Gradle property iamreal.versionCode; a build not given one has the first of its
// range; the development build's is fixed.
fun buildNumberOf(buildType: String): Int {
    val range = buildNumbers.getValue(buildType)
    if (buildType in fixedBuildNumber) return range.first
    return providers.gradleProperty("iamreal.versionCode").map { it.toInt() }.getOrElse(range.first)
}
// The ABIs of each kind of build: what goes out is for phones only; a debug build is also for the emulator on x86-64.
val releaseAbis = listOf("arm64-v8a")
val debugAbis = listOf("arm64-v8a", "x86_64")
// The libraries the app may carry: Kotlin's own and the annotations it names; Jetpack Compose for the
// screens (ui, foundation) and androidx.activity, and what those three bring with them, each by name.
// No SDK of anyone else, no Google Play services, nothing that sends anything anywhere.
val allowedLibraries = listOf(
    "org.jetbrains.kotlin:kotlin-stdlib",
    "org.jetbrains:annotations",
    // Asked for by name (dependencies, below).
    "androidx.activity:activity",
    "androidx.compose.foundation:foundation",
    "androidx.compose.ui:ui",
    // What they bring with them.
    "androidx.activity:activity-ktx",
    "androidx.annotation:annotation-experimental",
    "androidx.annotation:annotation-jvm",
    "androidx.arch.core:core-common",
    "androidx.arch.core:core-runtime",
    "androidx.autofill:autofill",
    "androidx.collection:collection-jvm",
    "androidx.collection:collection-ktx",
    "androidx.compose.animation:animation-android",
    "androidx.compose.animation:animation-core-android",
    "androidx.compose.foundation:foundation-android",
    "androidx.compose.foundation:foundation-layout-android",
    "androidx.compose.runtime:runtime-android",
    "androidx.compose.runtime:runtime-annotation-android",
    "androidx.compose.runtime:runtime-retain-android",
    "androidx.compose.runtime:runtime-saveable-android",
    "androidx.compose.ui:ui-android",
    "androidx.compose.ui:ui-geometry-android",
    "androidx.compose.ui:ui-graphics-android",
    "androidx.compose.ui:ui-text-android",
    "androidx.compose.ui:ui-unit-android",
    "androidx.compose.ui:ui-util-android",
    "androidx.concurrent:concurrent-futures",
    "androidx.core:core",
    "androidx.core:core-ktx",
    "androidx.core:core-viewtree",
    "androidx.customview:customview-poolingcontainer",
    "androidx.documentfile:documentfile",
    "androidx.dynamicanimation:dynamicanimation",
    "androidx.emoji2:emoji2",
    "androidx.graphics:graphics-path",
    "androidx.interpolator:interpolator",
    "androidx.legacy:legacy-support-core-utils",
    "androidx.lifecycle:lifecycle-common-jvm",
    "androidx.lifecycle:lifecycle-livedata",
    "androidx.lifecycle:lifecycle-livedata-core",
    "androidx.lifecycle:lifecycle-livedata-core-ktx",
    "androidx.lifecycle:lifecycle-process",
    "androidx.lifecycle:lifecycle-runtime-android",
    "androidx.lifecycle:lifecycle-runtime-compose-android",
    "androidx.lifecycle:lifecycle-runtime-ktx-android",
    "androidx.lifecycle:lifecycle-viewmodel",
    "androidx.lifecycle:lifecycle-viewmodel-android",
    "androidx.lifecycle:lifecycle-viewmodel-ktx",
    "androidx.lifecycle:lifecycle-viewmodel-savedstate-android",
    "androidx.loader:loader",
    "androidx.localbroadcastmanager:localbroadcastmanager",
    "androidx.navigationevent:navigationevent-android",
    "androidx.print:print",
    "androidx.profileinstaller:profileinstaller",
    "androidx.savedstate:savedstate-android",
    "androidx.savedstate:savedstate-compose-android",
    "androidx.savedstate:savedstate-ktx",
    "androidx.startup:startup-runtime",
    "androidx.tracing:tracing",
    "androidx.transition:transition",
    "androidx.versionedparcelable:versionedparcelable",
    "androidx.window:window",
    "androidx.window:window-core-android",
    "com.google.guava:listenablefuture",
    "org.jetbrains.kotlinx:kotlinx-coroutines-android",
    "org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm",
    "org.jetbrains.kotlinx:kotlinx-serialization-core-jvm",
    "org.jspecify:jspecify",
)
// The permissions the merged manifest may ask for: the network, for the server and the CRL archive; NFC, to read
// the card (issue #173); the reminder's notification, and being told the phone restarted, which forgets its alarm
// (issue #297).
val allowedPermissions = listOf(
    "android.permission.INTERNET",
    "android.permission.NFC",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.RECEIVE_BOOT_COMPLETED",
)

android {
    namespace = "tw.iamreal.app"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    ndkVersion = "29.0.14206865"

    defaultConfig {
        // The production app (ADR-0036); each build type adds its suffix. The site each talks to and the proof
        // log it signs for are in its build type's Environment.kt (src/<build type>/kotlin/).
        applicationId = "tw.iamreal.app"
        minSdk = minApi
        targetSdk = 36
        // The version shown (ADR-0036): a build for Google Play gets the date from its upload workflow
        // (android-version.sh) as a Gradle property; any other build is "dev". The build number: buildNumberOf.
        versionName = providers.gradleProperty("iamreal.versionName").getOrElse("dev")
    }

    buildTypes {
        debug {
            // The development build (ADR-0036): for a phone on a cable and for the emulator, next to the other two.
            applicationIdSuffix = ".dev"
            ndk { abiFilters += debugAbis }
        }
        release {
            // The production app (ADR-0036): phones only.
            ndk { abiFilters += releaseAbis }
            isMinifyEnabled = true
            proguardFiles("proguard-rules.pro")
            manifestPlaceholders["appDomain"] = appDomains.getValue("release")
        }
        create(testAppBuild) {
            // The test app (ADR-0036): built as the production app is, under its own identifier.
            initWith(getByName("release"))
            applicationIdSuffix = ".test"
            manifestPlaceholders["appDomain"] = appDomains.getValue(testAppBuild)
        }
        create(fakeBuild) {
            // The emulator test's: a debug build with src/fake/ in place of src/real/ (sourceSets, below).
            initWith(getByName("debug"))
            applicationIdSuffix = ".dev.$fakeBuild"
        }
    }

    buildFeatures {
        compose = true
    }

    sourceSets {
        // What the app is wired to (Target.kt): the card and the server of the installers that go out
        // and of a phone on a cable, or the fake card and this machine's server of the emulator test.
        getByName("debug").kotlin.directories.add("src/real/kotlin")
        getByName("release").kotlin.directories.add("src/real/kotlin")
        getByName(testAppBuild).kotlin.directories.add("src/real/kotlin")
        // The app domain's declaration (appDomains): the production app's and the test app's, not the development build's.
        for (buildType in appDomains.keys) getByName(buildType).manifest.srcFile("src/app-domain/AndroidManifest.xml")
        // TestingCore, for the library of the tests: in the fake build and the unit tests only.
        getByName(fakeBuild).kotlin.directories.add("src/testing/kotlin")
        // The emulator test's build is a development build: it has that build's name under the icon.
        getByName(fakeBuild).res.directories.add("src/debug/res")
        getByName("test").kotlin.directories.add("src/testing/kotlin")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    androidResources {
        // Both assets must be directly mappable. The asset packager unwraps files ending in .gz.
        noCompress += listOf("dat", "gzip")
    }

    packaging {
        // Descriptions of Kotlin's built-in types, read only by Kotlin's reflection library, which the app does not have.
        resources.excludes += "**/*.kotlin_builtins"
        // The one native library the installer has is ours (checkApk). androidx.graphics:graphics-path, which
        // comes with Compose, brings one for walking the segments of a path on Android 13 and older; the
        // screens draw no path, and the emulator test goes through every screen without it.
        jniLibs.excludes += "**/libandroidx.graphics.path.so"
    }

    // The list of libraries AGP would put in the installer, encrypted for Google Play: left out.
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    lint {
        abortOnError = true
        checkReleaseBuilds = true
    }
}

dependencies {
    // The screens (README.md, "工具和套件"). Exact versions; what they bring is in allowedLibraries.
    implementation("androidx.activity:activity:1.13.0")
    implementation("androidx.compose.foundation:foundation:1.11.4")
    implementation("androidx.compose.ui:ui:1.11.4")
    // Only for the tests on the JVM. The app itself uses no library but Kotlin's own.
    testImplementation("junit:junit:4.13.2")
    // The JSON reader Android has built in, for the JVM: the tests read spec/vectors/ with it.
    testImplementation("org.json:json:20260814")
}

/**
 * One build of the native library at a time: cargo leaves device-core/'s static library at the same path
 * with and without the feature `test-issuers`, and build-native.sh links what is there when cargo is done.
 */
abstract class OneAtATime : BuildService<BuildServiceParameters.None>

val nativeBuilds = gradle.sharedServices.registerIfAbsent("nativeBuilds", OneAtATime::class) { maxParallelUsages = 1 }

/** Runs build-native.sh for each ABI: `out/<abi>/libiamreal_device_core_jni.so`. */
abstract class BuildNative : DefaultTask() {
    @get:Input abstract val abis: ListProperty<String>
    @get:Input abstract val api: Property<Int>
    @get:Input abstract val ndk: Property<String>
    /** The library of the tests (build-native.sh, "test-issuers"): for the fake build only. */
    @get:Input abstract val testing: Property<Boolean>
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val sources: ConfigurableFileCollection
    @get:Internal abstract val script: RegularFileProperty
    @get:Internal abstract val circuitBuild: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty
    @get:Inject abstract val exec: ExecOperations

    @TaskAction
    fun build() {
        for (abi in abis.get()) {
            exec.exec {
                environment("ANDROID_NDK_ROOT", ndk.get())
                environment("IAMREAL_CARD_PROOF_BUILD", circuitBuild.get().asFile.path)
                commandLine(listOf(script.get().asFile.path, abi, api.get().toString(), out.get().dir(abi).asFile.path) + if (testing.get()) listOf("test-issuers") else emptyList())
            }
        }
    }
}

/** Runs build-native.sh for this machine: the library the unit tests load on the JVM. */
abstract class BuildNativeHost : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val sources: ConfigurableFileCollection
    @get:Internal abstract val script: RegularFileProperty
    @get:Internal abstract val circuitBuild: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty
    @get:Inject abstract val exec: ExecOperations

    @TaskAction
    fun build() {
        exec.exec {
            environment("JAVA_HOME", System.getProperty("java.home"))
            environment("IAMREAL_CARD_PROOF_BUILD", circuitBuild.get().asFile.path)
            commandLine(script.get().asFile.path, "host", out.get().asFile.path)
        }
    }
}

/** The digests of the uncompressed files the installer carries. */
object Hashes {
    fun sha256(input: InputStream): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val block = ByteArray(64 * 1024)
        while (true) {
            val read = input.read(block)
            if (read < 0) break
            digest.update(block, 0, read)
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    fun readBundled(lists: Iterable<File>): Map<String, String> =
        lists.flatMap { it.readLines() }.map { it.split("  ", limit = 2) }
            .mapNotNull { (hash, name) ->
                when {
                    name.endsWith(".dat") -> name to hash
                    name.endsWith(".proving.key") -> "$name.gzip" to hash
                    else -> null
                }
            }.toMap()
}

/** The methods a dex file calls or defines, each as the class's descriptor and the method's name: `Ljava/io/PrintStream;` to `println`. */
object Dex {
    fun methods(dex: ByteArray): List<Pair<String, String>> {
        val b = ByteBuffer.wrap(dex).order(ByteOrder.LITTLE_ENDIAN)
        // The header (Android's "Dalvik executable format"): the size and the place of each table.
        val (stringCount, strings) = b.getInt(0x38) to b.getInt(0x3c)
        val types = b.getInt(0x44)
        val (methodCount, methods) = b.getInt(0x58) to b.getInt(0x5c)
        fun string(i: Int): String {
            require(i in 0 until stringCount)
            var at = b.getInt(strings + 4 * i)
            // The length in UTF-16 units, as ULEB128, then the bytes up to a zero.
            while (dex[at].toInt() and 0x80 != 0) at++
            at++
            var end = at
            while (dex[end].toInt() != 0) end++
            return String(dex, at, end - at, Charsets.UTF_8)
        }
        return (0 until methodCount).map {
            val item = methods + 8 * it
            string(b.getInt(types + 4 * (b.getShort(item).toInt() and 0xffff))) to string(b.getInt(item + 4))
        }
    }
}

/** Packages the witness data and gzip keys after checking the uncompressed hashes. */
abstract class BundleFiles : DefaultTask() {
    @get:InputFiles abstract val lists: ConfigurableFileCollection
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val artifacts: ConfigurableFileCollection
    @get:Internal abstract val circuitBuild: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty

    @TaskAction
    fun bundle() {
        val dir = out.get().asFile
        dir.deleteRecursively()
        dir.mkdirs()
        val sourceDir = circuitBuild.get().asFile
        for ((asset, hash) in Hashes.readBundled(lists.files)) {
            val name = asset.substringBefore('.')
            val bits = name.substringAfterLast("rs")
            val gzip = asset.endsWith(".gzip")
            val source = sourceDir.resolve("$bits/" + if (gzip) "proving.key" else "${name}_cpp/$asset")
            if (!source.isFile) throw GradleException("Missing $source. Run circuits/card-proof/rebuild.sh first.")
            val dest = dir.resolve(asset)
            source.inputStream().buffered().use { input ->
                val output = dest.outputStream().buffered()
                val digest = MessageDigest.getInstance("SHA-256")
                DigestInputStream(input, digest).use { checked ->
                    output.use {
                        if (gzip) GZIPOutputStream(it).use { zipped -> checked.copyTo(zipped) }
                        else checked.copyTo(it)
                    }
                }
                val actual = digest.digest().joinToString("") { "%02x".format(it) }
                if (actual != hash) throw GradleException("The SHA-256 of $source is not the listed one")
            }
        }
    }
}

/** Copies design/'s files into the app's resources (res/), as they are: designResources. */
abstract class CopyDesign : DefaultTask() {
    /** Each file, by where it goes in res/. */
    @get:Internal abstract val resources: MapProperty<String, File>
    @get:InputFiles val sources get() = resources.get().values
    @get:Input val names get() = resources.get().keys.toList()
    @get:OutputDirectory abstract val out: DirectoryProperty

    @TaskAction
    fun copy() {
        val dir = out.get().asFile
        dir.deleteRecursively()
        for ((resource, source) in resources.get()) source.copyTo(dir.resolve(resource))
    }
}

/**
 * Fails when the merged manifest is of another app, has a build number outside its build type's range
 * (buildNumbers), asks for a permission that is not allowed, names the advertising ID anywhere, has a
 * component other apps can call besides the app's one activity, or is opened by an address other than the
 * App Links of its build type's app domains (appDomains).
 */
abstract class CheckManifest : DefaultTask() {
    @get:InputFile abstract val manifest: RegularFileProperty
    @get:Input abstract val id: Property<String>
    @get:Input abstract val lowestBuild: Property<Int>
    @get:Input abstract val highestBuild: Property<Int>
    @get:Input abstract val allowed: ListProperty<String>
    /** The hosts whose App Links this build type declares (appDomains). */
    @get:Input abstract val domains: ListProperty<String>

    @TaskAction
    fun check() {
        val file = manifest.get().asFile
        if (file.readText().contains("AD_ID")) throw GradleException("the merged manifest names AD_ID: $file")
        val factory = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }
        val root = factory.newDocumentBuilder().parse(file).documentElement
        if (root.getAttribute("package") != id.get()) throw GradleException("the merged manifest is of ${root.getAttribute("package")}, not ${id.get()}")
        val build = root.getAttributeNS("http://schemas.android.com/apk/res/android", "versionCode")
        if (build.toIntOrNull() !in lowestBuild.get()..highestBuild.get()) {
            throw GradleException("the build number (versionCode) of ${id.get()} is $build, not from ${lowestBuild.get()} to ${highestBuild.get()} (app/build.gradle.kts, buildNumbers)")
        }
        val asked = mutableListOf<String>()
        val open = mutableListOf<String>()
        val android = "http://schemas.android.com/apk/res/android"
        val nodes = root.getElementsByTagName("*")
        for (i in 0 until nodes.length) {
            val node = nodes.item(i) as org.w3c.dom.Element
            if (node.tagName.startsWith("uses-permission")) asked += node.getAttributeNS(android, "name")
            // A component a library brought in that other apps could call.
            if (node.tagName in listOf("activity", "activity-alias", "service", "receiver", "provider") && node.getAttributeNS(android, "exported") == "true") {
                open += node.getAttributeNS(android, "name")
            }
        }
        val extra = asked - allowed.get().toSet()
        if (extra.isNotEmpty()) throw GradleException("the merged manifest asks for permissions that are not in app/build.gradle.kts: $extra")
        if (open != listOf("tw.iamreal.app.MainActivity")) throw GradleException("the components of the merged manifest that other apps can call are $open, not the one activity")
        checkAppDomains(root)
    }

    /**
     * The addresses that open the app (README.md, "app 網域"): only App Links of this build type's app domains
     * (appDomains), each on the one activity, verified by the system (autoVerify), https, the whole host and
     * any path. No address of anything else opens the app: no scheme of its own, no http, no other host, no
     * wildcard host, no path or port that would make the declaration other than the host's.
     */
    private fun checkAppDomains(root: org.w3c.dom.Element) {
        val android = "http://schemas.android.com/apk/res/android"
        fun children(node: org.w3c.dom.Element, tag: String) =
            (0 until node.childNodes.length).map { node.childNodes.item(it) }.filterIsInstance<org.w3c.dom.Element>().filter { it.tagName == tag }
        val declared = mutableListOf<String>()
        val filters = root.getElementsByTagName("intent-filter")
        for (i in 0 until filters.length) {
            val filter = filters.item(i) as org.w3c.dom.Element
            val data = children(filter, "data")
            if (data.isEmpty()) continue
            val component = (filter.parentNode as org.w3c.dom.Element).getAttributeNS(android, "name")
            val actions = children(filter, "action").map { it.getAttributeNS(android, "name") }.toSet()
            val categories = children(filter, "category").map { it.getAttributeNS(android, "name") }.toSet()
            val schemes = data.mapNotNull { d -> d.getAttributeNS(android, "scheme").takeIf { it.isNotEmpty() } }.toSet()
            val hosts = data.mapNotNull { d -> d.getAttributeNS(android, "host").takeIf { it.isNotEmpty() } }
            // Any attribute of <data> but the scheme and the host: a path, a port, a type, a fragment, a query.
            val more = data.flatMap { d ->
                (0 until d.attributes.length).map { d.attributes.item(it) }
                    .filter { it.namespaceURI == android && it.localName != "scheme" && it.localName != "host" }
                    .map { it.localName }
            }
            val problems = listOfNotNull(
                "on $component, not the one activity".takeIf { component != "tw.iamreal.app.MainActivity" },
                "not verified by the system (autoVerify)".takeIf { filter.getAttributeNS(android, "autoVerify") != "true" },
                "actions $actions, not VIEW".takeIf { actions != setOf("android.intent.action.VIEW") },
                "categories $categories, not DEFAULT and BROWSABLE".takeIf { categories != setOf("android.intent.category.DEFAULT", "android.intent.category.BROWSABLE") },
                "schemes $schemes, not https alone".takeIf { schemes != setOf("https") },
                "no host".takeIf { hosts.isEmpty() },
                "more than the scheme and the host: $more".takeIf { more.isNotEmpty() },
            )
            if (problems.isNotEmpty()) throw GradleException("the merged manifest of ${id.get()} has addresses that open the app other than its app domains (app/build.gradle.kts, appDomains): ${problems.joinToString("; ")}")
            declared += hosts
        }
        if (declared.sorted() != domains.get().sorted()) {
            throw GradleException("the app domains of ${id.get()} in the merged manifest are $declared, not ${domains.get()} (app/build.gradle.kts, appDomains)")
        }
    }
}

/** The one exception to #92 and #527 is FaceLink.kt: #1050 lets it read an app-domain face code for the picker. */
abstract class CheckIncomingLinks : DefaultTask() {
    @get:InputFiles abstract val jars: ListProperty<RegularFile>
    @get:InputFiles abstract val classes: ListProperty<Directory>

    @TaskAction
    fun check() {
        for (dir in classes.get()) {
            for (file in dir.asFile.walkTopDown().filter { it.extension == "class" }) checkClass(file.readBytes())
        }
        for (jar in jars.get()) ZipFile(jar.asFile).use { zip ->
            for (entry in zip.entries().asSequence().filter { it.name.endsWith(".class") }) {
                zip.getInputStream(entry).use { checkClass(it.readBytes()) }
            }
        }
    }

    private fun checkClass(bytes: ByteArray) {
        val reader = ClassReader(bytes)
        val reads = setOf("getData", "getDataString", "getScheme", "toUri", "toURI", "toString")
        reader.accept(object : ClassVisitor(Opcodes.ASM9) {
            override fun visitMethod(access: Int, name: String, descriptor: String, signature: String?, exceptions: Array<out String>?) =
                object : MethodVisitor(Opcodes.ASM9) {
                    override fun visitMethodInsn(opcode: Int, owner: String, method: String, descriptor: String, isInterface: Boolean) {
                        checkRead(owner, method)
                    }

                    override fun visitLdcInsn(value: Any?) {
                        if (value is Handle) checkRead(value.owner, value.name)
                    }

                    override fun visitInvokeDynamicInsn(name: String, descriptor: String, bootstrapMethodHandle: Handle, vararg bootstrapMethodArguments: Any) {
                        for (handle in bootstrapMethodArguments.filterIsInstance<Handle>()) checkRead(handle.owner, handle.name)
                    }

                    private fun checkRead(owner: String, method: String) {
                        if (owner != "android/content/Intent" || method !in reads) return
                        if (reader.className == "tw/iamreal/app/faces/FaceLinkKt" && method == "getDataString") return
                        throw GradleException("${reader.className}.$name reads an Intent address via $method; see FaceLink.kt (#1050)")
                    }
                }
        }, ClassReader.SKIP_DEBUG or ClassReader.SKIP_FRAMES)
    }
}

/** Fails when the app carries a library that is not on the list: an SDK of someone else, or anything that came with one. */
abstract class CheckLibraries : DefaultTask() {
    @get:Input abstract val libraries: SetProperty<String>
    @get:Input abstract val allowed: ListProperty<String>

    @TaskAction
    fun check() {
        val extra = libraries.get() - allowed.get().toSet()
        if (extra.isNotEmpty()) throw GradleException("the app carries libraries that are not in app/build.gradle.kts: $extra")
    }
}

/**
 * Fails when an installer (an APK, or the bundle Google Play takes) is not
 * what goes out (README.md, "建置時的檢查"):
 * a native library for anything but the ABIs given, or any but ours; a
 * bundled file missing, extra or changed; the production site or the
 * production log's scope string in the Kotlin code; a call that writes
 * to Android's log; the fake card, or the library of the tests with its test issuer
 * keys (unless `testing`: the fake build, which goes nowhere).
 */
abstract class CheckApk : DefaultTask() {
    @get:InputDirectory @get:Optional abstract val apks: DirectoryProperty
    @get:InputFile @get:Optional abstract val aab: RegularFileProperty
    @get:InputFiles abstract val lists: ConfigurableFileCollection
    @get:Input abstract val abis: ListProperty<String>
    @get:Input abstract val silent: Property<Boolean>
    @get:Input abstract val id: Property<String>
    @get:Input abstract val allowed: ListProperty<String>
    @get:Input abstract val testing: Property<Boolean>
    /** The build type is on the test site (onTestSite): it names the test site and nothing of production. One that is not is the production app: it names the production site and nothing of the test site. */
    @get:Input abstract val testSite: Property<Boolean>
    /** design/'s files the installer carries as they are (designResources). */
    @get:InputFiles abstract val design: ConfigurableFileCollection

    @TaskAction
    fun check() {
        val file = if (aab.isPresent) {
            aab.get().asFile
        } else {
            val files = apks.get().asFile.listFiles { f -> f.extension == "apk" }.orEmpty()
            if (files.size != 1) throw GradleException("not exactly one installer in ${apks.get().asFile}")
            files[0]
        }
        // A bundle holds the app's one module under base/, with what an APK has at its top.
        val top = if (aab.isPresent) "base/" else ""
        val problems = mutableListOf<String>()
        ZipFile(file).use { zip ->
            val all = zip.entries().asSequence().map { it.name }.toList()
            val modules = all.filter { "/" in it && !it.startsWith("BUNDLE-METADATA/") }.map { it.substringBefore("/") }.toSet()
            if (aab.isPresent && modules != setOf("base")) problems += "the modules are $modules, not base alone"
            val names = all.filter { it.startsWith(top) }.map { it.removePrefix(top) }
            val read = { name: String -> zip.getInputStream(zip.getEntry(top + name)).use { it.readBytes() } }

            if (aab.isPresent) {
                // The manifest a bundle carries is not text, but the names in it are: the app's
                // identifier, and any permission it asks for.
                val manifest = String(read("manifest/AndroidManifest.xml"), Charsets.ISO_8859_1)
                if (!manifest.contains(id.get())) problems += "the manifest is not of ${id.get()}"
                if (manifest.contains("AD_ID")) problems += "the manifest names AD_ID"
                val asked = Regex("[A-Za-z0-9_.]+\\.permission\\.[A-Za-z0-9_.]+").findAll(manifest).map { it.value }.toSet()
                val extra = asked - allowed.get().toSet()
                if (extra.isNotEmpty()) problems += "the manifest asks for permissions that are not in app/build.gradle.kts: $extra"
            }

            val libs = names.filter { it.startsWith("lib/") }.sorted()
            val wantLibs = abis.get().map { "lib/$it/libiamreal_device_core_jni.so" }.sorted()
            if (libs != wantLibs) problems += "the native libraries are $libs, not $wantLibs"

            val bundled = Hashes.readBundled(lists.files)
            val assets = names.filter { it.startsWith("assets/") }.map { it.removePrefix("assets/") }.sorted()
            if (assets != bundled.keys.sorted()) problems += "the bundled files are $assets, not ${bundled.keys.sorted()}"
            for (name in assets) {
                val expected = bundled[name] ?: continue
                val entry = zip.getEntry("${top}assets/$name")
                if (top.isEmpty() && entry.method != ZipEntry.STORED) problems += "assets/$name is not directly mappable"
                zip.getInputStream(entry).buffered().use { stream ->
                    val actual = if (name.endsWith(".gzip")) {
                        GZIPInputStream(stream).use(Hashes::sha256)
                    } else {
                        Hashes.sha256(stream)
                    }
                    if (actual != expected) problems += "the uncompressed SHA-256 of assets/$name is not the listed one"
                }
            }

            // design/'s files are in the resources as they are in the repository, byte for byte. Found by their
            // bytes: a release APK has its resources under shortened names (res/c7.otf), a bundle under their own.
            val resources = names.filter { it.startsWith("res/") }
            for (source in design.files) {
                val want = source.readBytes()
                val sameSize = resources.filter { zip.getEntry(top + it).size == want.size.toLong() }
                if (sameSize.none { read(it).contentEquals(want) }) problems += "no file in res/ is $source as it is"
            }

            // Every library the native library asks the system for is named in it as text.
            for (lib in libs) {
                val text = String(read(lib), Charsets.ISO_8859_1)
                if (text.contains("liblog.so")) problems += "$lib links Android's log (liblog.so)"
                // The mark of device-core/prover/src/lib.rs: the library takes issuer keys from its caller.
                if (!testing.get() && text.contains("iamreal-device-core:testing-issuer-keys")) problems += "$lib is the library of the tests: it trusts issuer keys other than MOICA's"
            }
            // A class, a method or a text the Kotlin code refers to is in the dex file as text.
            // A build type talks to its site (onTestSite, ADR-0036, Environment.kt): the site's address is in a
            // dex (in a release build, as the start of the addresses R8 put together). The fake build talks to this
            // machine instead.
            val siteAddress = if (testSite.get()) "https://test.iamreal.tw" else "https://iamreal.tw"
            // What the other site's build has and this one must not: the addresses of the other site (the test
            // site's app domain with them) and the scope string of its proof log.
            val otherSite = if (testSite.get()) {
                listOf("//iamreal.tw", "//data.iamreal.tw", "iamreal:public:")
            } else {
                listOf("test.iamreal.tw", "test-data.iamreal.tw", "test-app.iamreal.tw", "iamreal-test:public:")
            }
            val (thisKind, otherKind) = if (testSite.get()) "on the test site" to "production" else "of the production app" to "the test site"
            var talksToSite = false
            for (dex in names.filter { it.endsWith(".dex") }) {
                val text = String(read(dex), Charsets.ISO_8859_1)
                if (text.contains(siteAddress)) talksToSite = true
                for (other in otherSite) {
                    if (text.contains(other)) problems += "$dex holds $other: a build $thisKind names nothing of $otherKind"
                }
                // The fake card and the session that trusts test keys are in the emulator test's build alone.
                for (fake in listOf("Ltw/iamreal/app/fake/", "TestingCore")) {
                    if (!testing.get() && text.contains(fake)) problems += "$dex holds $fake: only the fake build has the fake card and the test keys"
                }
                if (!silent.get()) continue
                // Android's own log is not referred to at all. System.out and System.err are PrintStreams, and
                // java.util.logging ends in Android's log too: no method of either is called but the one that
                // makes a Logger, which writes nothing. printStackTrace writes to System.err.
                if (text.contains("Landroid/util/Log;")) problems += "$dex refers to Landroid/util/Log;: a release build writes no log"
                val writes = Dex.methods(read(dex)).filter { (owner, method) ->
                    owner == "Landroid/util/Log;" || owner == "Ljava/io/PrintStream;" || (owner == "Ljava/util/logging/Logger;" && method != "getLogger") || method == "printStackTrace"
                }.map { (owner, method) -> "$owner.$method" }.toSet()
                if (writes.isNotEmpty()) problems += "$dex calls $writes: a release build writes no log"
            }
            if (!testing.get() && !talksToSite) problems += "no dex holds $siteAddress: the build talks to its site"
        }
        if (problems.isNotEmpty()) throw GradleException("$file:\n" + problems.joinToString("\n"))
    }
}

/**
 * design/'s files the app carries as they are, by where they go in its resources (res/): the sentences of the
 * card proof and of the app, the timelines of the demonstrations of steps 2 and 6, the subset of the headings' typeface, and
 * the example card the home screen's picture draws (the link preview of the card page of design/copy/home.md's example, as
 * the server draws it).
 * Each is design/'s own file, not a copy kept here.
 */
val designResources = mapOf(
    "raw/card_proof_copy.json" to rootProject.file("../design/copy/card-proof.json"),
    "raw/app_copy.json" to rootProject.file("../design/copy/app.json"),
    "raw/hang_motion.json" to rootProject.file("../design/motion/hang.json"),
    "raw/sense_motion.json" to rootProject.file("../design/motion/sense.json"),
    "font/genryumin2tw_b.otf" to rootProject.file("../design/fonts/GenRyuMin2TW-B.otf"),
    "raw/home_card.png" to rootProject.file("../design/screens/proof-og-image.png"),
)

val core = rootProject.file("../device-core")
val generations = listOf(2048, 4096)
fun witnessPath(bits: Int) = "$bits/card_proof_rs${bits}_cpp"
val proofAssets = layout.buildDirectory.dir("proof-assets")
val bundleProofFiles = tasks.register<BundleFiles>("bundleProofFiles") {
    lists.from(circuitManifest)
    artifacts.from(cardProofBuild.map { dir ->
        generations.flatMap { bits -> listOf(dir.resolve("$bits/proving.key"), dir.resolve("${witnessPath(bits)}/card_proof_rs$bits.dat")) }
    })
    circuitBuild.set(project.layout.dir(cardProofBuild))
    out = proofAssets
}
val nativeSources = files(
    rootProject.file("build-native.sh"),
    rootProject.file("jni"),
    core.resolve("Cargo.toml"),
    core.resolve("Cargo.lock"),
    core.resolve("rust-toolchain.toml"),
    core.resolve(".cargo/config.toml"),
    core.resolve("include"),
    core.resolve("prover/native"),
    rootProject.file("../circuits/sha256.sh"),
    cardProofBuild.map { dir -> generations.map { bits -> dir.resolve(witnessPath(bits)) } },
    fileTree(core.resolve("checks")) { include("Cargo.toml", "build.rs", "src/**") },
    fileTree(core.resolve("vendor/spartan2")) { include("Cargo.toml", "src/**") },
    fileTree(core.resolve("prover")) { include("Cargo.toml", "build.rs", "src/**") },
)

val buildNativeHost = tasks.register<BuildNativeHost>("buildNativeHost") {
    usesService(nativeBuilds)
    sources.from(nativeSources)
    script = rootProject.file("build-native.sh")
    circuitBuild.set(project.layout.dir(cardProofBuild))
    out = layout.buildDirectory.dir("native/host")
}

androidComponents {
    // The unit tests run against the code of the app that goes out: all of them in the development build's,
    // and in the production app's and the test app's the one of what each build type has of its own (its
    // Environment.kt: BuildTest). AGP makes unit tests for debug alone unless told. The fake build has the
    // emulator test.
    beforeVariants { variant ->
        (variant as com.android.build.api.variant.HasUnitTestBuilder).enableUnitTest = variant.buildType != fakeBuild
    }
    onVariants { variant ->
        val name = variant.name.replaceFirstChar { it.uppercase() }
        // The two that go to Google Play: the production app and the test app.
        val toGooglePlay = variant.buildType == "release" || variant.buildType == testAppBuild
        val fake = variant.buildType == fakeBuild
        val variantAbis = if (toGooglePlay) releaseAbis else debugAbis
        val variantId = ids.getValue(variant.buildType!!)
        val variantBuilds = buildNumbers.getValue(variant.buildType!!)
        for (output in variant.outputs) output.versionCode.set(buildNumberOf(variant.buildType!!))
        // The network, and what androidx.core declares for itself: a permission of this app's own, which only this app holds.
        val variantPermissions = allowedPermissions + "$variantId.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"

        val native = tasks.register<BuildNative>("buildNative$name") {
            abis = variantAbis
            api = minApi
            ndk = androidComponents.sdkComponents.ndkDirectory.map { it.asFile.path }
            testing = fake
            usesService(nativeBuilds)
            sources.from(nativeSources)
            script = rootProject.file("build-native.sh")
            circuitBuild.set(project.layout.dir(cardProofBuild))
        }
        variant.sources.jniLibs!!.addGeneratedSourceDirectory(native, BuildNative::out)

        variant.sources.assets!!.addGeneratedSourceDirectory(bundleProofFiles, BundleFiles::out)

        val copyDesign = tasks.register<CopyDesign>("copyDesign$name") {
            resources = designResources
        }
        variant.sources.res!!.addGeneratedSourceDirectory(copyDesign, CopyDesign::out)

        val checkIncomingLinks = tasks.register<CheckIncomingLinks>("checkIncomingLinks$name")
        variant.artifacts.forScope(ScopedArtifacts.Scope.PROJECT).use(checkIncomingLinks)
            .toGet(ScopedArtifact.CLASSES, CheckIncomingLinks::jars, CheckIncomingLinks::classes)

        val checkManifest = tasks.register<CheckManifest>("checkManifest$name") {
            dependsOn(checkIncomingLinks)
            manifest = variant.artifacts.get(SingleArtifact.MERGED_MANIFEST)
            allowed = variantPermissions
            id = variantId
            lowestBuild = variantBuilds.first
            highestBuild = variantBuilds.last
            domains = listOfNotNull(appDomains[variant.buildType!!])
        }
        val checkApk = tasks.register<CheckApk>("checkApk$name") {
            design.from(designResources.values)
            apks = variant.artifacts.get(SingleArtifact.APK)
            lists.from(circuitManifest)
            abis = variantAbis
            silent = toGooglePlay
            id = variantId
            allowed = variantPermissions
            testing = fake
            testSite = variant.buildType in onTestSite
        }
        val checkLibraries = tasks.register<CheckLibraries>("checkLibraries$name") {
            // Every file the app is packaged with, by where it came from: a module of a repository
            // as group:name, anything else (a jar or an aar given as a file) as Gradle names it.
            libraries = variant.runtimeConfiguration.incoming.artifacts.resolvedArtifacts.map { artifacts ->
                artifacts.map { it.id.componentIdentifier }
                    .map { if (it is ModuleComponentIdentifier) "${it.group}:${it.module}" else it.displayName }
                    .toSet()
            }
            allowed = allowedLibraries
        }
        tasks.named("check") { dependsOn(checkManifest, checkApk, checkLibraries) }
        // The unit tests of each build type know which app they are testing (BuildTest).
        tasks.matching { it.name == "test${name}UnitTest" }.configureEach {
            this as Test
            systemProperty("iamreal.app", variantId)
            systemProperty("iamreal.onTestSite", (variant.buildType in onTestSite).toString())
            if (toGooglePlay) filter { includeTestsMatching("tw.iamreal.app.BuildTest") }
        }
        val checkBundle = tasks.register<CheckApk>("checkBundle$name") {
            design.from(designResources.values)
            aab = variant.artifacts.get(SingleArtifact.BUNDLE)
            lists.from(circuitManifest)
            abis = variantAbis
            silent = toGooglePlay
            id = variantId
            allowed = variantPermissions
            testing = fake
            testSite = variant.buildType in onTestSite
        }
        // Whoever makes an installer gets it checked, whichever task makes it: an APK
        // (assemble, package) or the bundle Google Play takes (bundle).
        tasks.matching { it.name == "assemble$name" || it.name == "package$name" }.configureEach { finalizedBy(checkManifest, checkApk, checkLibraries) }
        tasks.matching { it.name == "bundle$name" }.configureEach { finalizedBy(checkManifest, checkBundle, checkLibraries) }
    }
}

// No start-up profile in the installer: the libraries of the screens bring one (a list of their methods for
// Android to compile ahead), which the build would add to assets/ next to the bundled files.
tasks.configureEach {
    if (name.matches(Regex("(compile|merge|expand).*ArtProfile.*"))) enabled = false
}

// The unit tests run on the JVM of this machine, against the same Rust and the same JNI layer built for it.
tasks.withType<Test>().configureEach {
    // The library is an input: a change in device-core/ or jni/ runs the tests again.
    inputs.files(buildNativeHost)
    systemProperty("java.library.path", layout.buildDirectory.dir("native/host").get().asFile.path)
    systemProperty("iamreal.vectors", rootProject.file("../spec/vectors").path)
    inputs.files(bundleProofFiles)
    systemProperty("iamreal.bundled", proofAssets.get().asFile.path)
    systemProperty("iamreal.copy", rootProject.file("../design/copy").path)
    // The name under the icon of each app (ADR-0036): the production app's in main/, the test app's in trial/, the development build's in debug/.
    systemProperty("iamreal.strings.production", file("src/main/res/values/strings.xml").path)
    systemProperty("iamreal.strings.test", file("src/$testAppBuild/res/values/strings.xml").path)
    systemProperty("iamreal.strings.dev", file("src/debug/res/values/strings.xml").path)
    inputs.files("src/main/res/values/strings.xml", "src/$testAppBuild/res/values/strings.xml", "src/debug/res/values/strings.xml")
    inputs.dir(rootProject.file("../spec/vectors"))
    inputs.files(rootProject.file("../design/copy/app.md"), rootProject.file("../design/copy/app.json"))
    // Where the card is on the server's image (FacesViewTest).
    inputs.files(rootProject.file("../docs/api/card-proof/face-preview.md"))
    // The timelines the answers of spec/vectors/teaching-animation.json are for (HangMotionTest, SenseMotionTest).
    inputs.files(rootProject.file("../design/motion/hang.json"), rootProject.file("../design/motion/sense.json"))
}
