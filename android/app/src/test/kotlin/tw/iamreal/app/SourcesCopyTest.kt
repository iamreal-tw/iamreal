package tw.iamreal.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The app's Kotlin sources take every sentence from design/copy/card-proof.json and app.json: each key
 * they name (`say("group.key"`, `has("group.key"`) is in one of them, and outside comments they write no character of
 * Chinese of their own. So a sentence taken out of the copy cannot stay on a screen. The same check as
 * ios/Tests/BuildTests.swift and web/test/copy.test.ts.
 */
class SourcesCopyTest {
    private val copy = File(System.getProperty("iamreal.copy"))
    private val sources = copy.resolve("../../android/app/src/main/kotlin").normalize()

    private fun files(): List<File> = sources.walk().filter { it.isFile && it.extension == "kt" }.toList()

    @Test
    fun `every key the sources name is in card-proof json or app json`() {
        val files = listOf(JSONObject(File(copy, "card-proof.json").readText()), JSONObject(File(copy, "app.json").readText()))
        val key = Regex("""\b(?:say|has)\("([a-z_]+)\.([a-z_]+)"""")
        var named = 0
        for (file in files()) {
            for (match in key.findAll(file.readText())) {
                val (group, name) = match.destructured
                assertTrue("${file.name} names $group.$name, which neither design/copy/card-proof.json nor app.json has", files.any { it.optJSONObject(group)?.has(name) == true })
                named++
            }
        }
        assertTrue("the check found the sources' keys ($named)", named > 100)
    }

    /**
     * The splash stays for 1.2 seconds in every build: its length is written once, in the sources every build has. The emulator
     * test reads the first screen without a longer one (src/fake/, FirstScreen.kt; #983).
     */
    @Test
    fun `the splash stays for 1200 ms in every build`() {
        val lengths = sources.resolve("../..").normalize().walk().filter { it.isFile && it.extension == "kt" && "test" !in it.relativeTo(sources.resolve("../..").normalize()).path.split("/") }
            .flatMap { file -> Regex("""SPLASH_MS\s*=\s*(\S+)""").findAll(file.readText()).map { "${file.name}: ${it.groupValues[1]}" } }.toList()
        assertEquals(listOf("MainActivity.kt: 1_200L"), lengths)
    }

    /**
     * The permit to choose a face is kept on the phone (#900, #902), and is in no line of a log, no count and no feedback:
     * the app writes no log at all, and the sources of the counts and of the feedback do not name the permit. Nothing
     * reports a crash but the system itself, and what describes the permit has no text of it (KeptProofsTest).
     */
    @Test
    fun `the sources write no log, and the counts and the feedback name no permit`() {
        val logs = Regex("""\bLog\.[a-z]+\(|\bprintln\(|\bprint\(|printStackTrace|System\.(out|err)|Logger|Timber|Crashlytics|Sentry""")
        val found = files().flatMap { file ->
            file.readLines().withIndex().filter { (_, line) -> logs.containsMatchIn(line.substringBefore("//")) }.map { (at, line) -> "${file.name}:${at + 1}: ${line.trim()}" }
        }
        assertEquals("lines of the sources that write a log", emptyList<String>(), found)
        val sending = files().filter { it.parentFile.name == "feedback" || it.name == "Counts.kt" }
        assertTrue("the check found the sources of the counts and of the feedback", sending.size >= 2 && sending.any { it.name == "Counts.kt" })
        assertEquals(emptyList<String>(), sending.filter { it.readText().contains("permit", ignoreCase = true) }.map { it.name })
    }

    @Test
    fun `the sources write no sentence of their own`() {
        val chinese = Regex("[\\u2E80-\\u9FFF\\uFF00-\\uFFEF]")
        val found = files().flatMap { file ->
            file.readLines().withIndex()
                .filter { (_, line) -> chinese.containsMatchIn(line.substringBefore("//")) && !line.trimStart().startsWith("*") && !line.trimStart().startsWith("/*") }
                .map { (at, line) -> "${file.name}:${at + 1}: ${line.trim()}" }
        }
        assertEquals("lines of the sources with words of their own", emptyList<String>(), found)
        assertTrue(files().size > 10)
    }
}
