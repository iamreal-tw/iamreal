// The Android app (README.md). Google Maven serves Android groups. A build
// uses one Maven Central endpoint for every other group, with the same
// dependency verification whether it uses Central or its mirror.
pluginManagement {
    repositories {
        exclusiveContent {
            forRepository { google() }
            filter {
                includeGroupAndSubgroups("com.android")
                includeGroupAndSubgroups("androidx")
                includeGroupAndSubgroups("com.google.android")
            }
        }
        // JetBrains' plugins and Google's Guava, Gson and other Central
        // libraries resolve here without a request to Google Maven.
        if (providers.gradleProperty("iamreal.mavenCentralMirror").orNull == "true") {
            maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
        } else {
            mavenCentral()
        }
    }
}

dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
    repositories {
        exclusiveContent {
            forRepository { google() }
            filter {
                includeGroupAndSubgroups("com.android")
                includeGroupAndSubgroups("androidx")
                includeGroupAndSubgroups("com.google.android")
            }
        }
        if (providers.gradleProperty("iamreal.mavenCentralMirror").orNull == "true") {
            maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
        } else {
            mavenCentral()
        }
    }
}

rootProject.name = "iamreal-android"
include(":app")
if (providers.gradleProperty("iamreal.measurement").orNull == "true") {
    include(":measure")
}
