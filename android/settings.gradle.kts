// The Android app (README.md). Plugins and libraries come from Google's
// Maven repository and Maven Central only; what was downloaded is checked
// against gradle/verification-metadata.xml.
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
        mavenCentral()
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
        mavenCentral()
    }
}

rootProject.name = "iamreal-android"
include(":app")
