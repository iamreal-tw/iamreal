plugins {
    id("com.android.application")
}

abstract class MeasurementFiles : Sync() {
    @get:OutputDirectory abstract val directory: DirectoryProperty
}

abstract class MeasurementNative : Exec() {
    @get:OutputDirectory abstract val directory: DirectoryProperty
}

// Use the same checked artifacts and native build script as the fake-card tests.
val app = evaluationDependsOn(":app")
val repo = rootProject.projectDir.parentFile
val artifactDir = providers.environmentVariable("IAMREAL_CARD_PROOF_BUILD")
    .map(rootProject::file).orElse(rootProject.layout.buildDirectory.dir("card-proof").map { it.asFile })
val fixtures = layout.buildDirectory.dir("fixtures")
val makeFixtures = tasks.register<Exec>("makeFixtures") {
    val script = project.file("make-fixtures.mjs")
    inputs.files(script, repo.resolve("web/test/fixtures/native-proof-randomness.mjs"),
        repo.resolve("spec/proof-verification.md"))
    inputs.dir(repo.resolve("spec/vectors"))
    outputs.dir(fixtures)
    commandLine("node", script, fixtures.get().asFile)
}
val measurementAssets = tasks.register<MeasurementFiles>("measurementAssets") {
    from(app.tasks.named("bundleProofFiles"))
    from(makeFixtures)
    directory = layout.buildDirectory.dir("generated/measurement-assets")
    into(directory)
}
val measurementJni = tasks.register<MeasurementNative>("measurementJni") {
    val home = providers.systemProperty("user.home").get()
    val cargoHome = providers.environmentVariable("CARGO_HOME").getOrElse("$home/.cargo")
    // Rust's panic locations can otherwise include the local account and checkout paths.
    val pathRemaps = listOf("$home=/build/home", "$cargoHome=/build/cargo", "$repo=/source")
        .joinToString("\u001f") { "--remap-path-prefix=$it" }
    inputs.files(app.tasks.named("buildNativeFake").get().inputs.files)
    inputs.property("pathRemaps", pathRemaps)
    usesService(gradle.sharedServices.registrations.getByName("nativeBuilds").service)
    environment("CARGO_ENCODED_RUSTFLAGS", pathRemaps)
    environment("CARGO_TARGET_DIR", repo.resolve("device-core/target").path)
    environment("IAMREAL_CARD_PROOF_BUILD", artifactDir.get().path)
    environment("TMPDIR", "/tmp")
    directory = layout.buildDirectory.dir("generated/measurement-jni")
    commandLine(rootProject.file("build-native.sh"), "arm64-v8a", "29",
        directory.get().dir("arm64-v8a").asFile, "test-issuers")
}

android {
    namespace = "tw.iamreal.app.measure"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    ndkVersion = "29.0.14206865"

    defaultConfig {
        applicationId = "tw.iamreal.app.measure"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        ndk { abiFilters += "arm64-v8a" }
    }

    sourceSets.getByName("debug").apply {
        kotlin.directories.add("../app/src/main/kotlin/tw/iamreal/app/core")
        kotlin.directories.add("../app/src/testing/kotlin/tw/iamreal/app/core")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    androidResources { noCompress += listOf("dat", "gzip") }
    dependenciesInfo { includeInApk = false }
    lint { abortOnError = true }
}

androidComponents {
    val ndk = sdkComponents.ndkDirectory
    measurementJni.configure {
        inputs.property("ndk", ndk.map { it.asFile.name })
        doFirst { environment("ANDROID_NDK_ROOT", ndk.get().asFile.path) }
    }
    beforeVariants { it.enable = it.buildType == "debug" }
    onVariants { variant ->
        variant.sources.assets!!.addGeneratedSourceDirectory(measurementAssets, MeasurementFiles::directory)
        variant.sources.jniLibs!!.addGeneratedSourceDirectory(measurementJni, MeasurementNative::directory)
    }
}
