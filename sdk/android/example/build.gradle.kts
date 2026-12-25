plugins {
    id("com.android.application")
}

val commit = providers.exec { commandLine("git", "rev-parse", "--short", "HEAD") }
    .standardOutput.asText.map { it.trim() }

android {
    namespace = "io.github.ingoau.errata.example"
    compileSdk = 37
    defaultConfig {
        minSdk = 26
        targetSdk = 37
        versionCode = 3
        versionName = "1.2.0"
        buildConfigField("String", "GIT_COMMIT", "\"${commit.get()}\"")
    }
    buildFeatures {
        buildConfig = true
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // In your own app: implementation("com.github.ingoau:errata:<version>")
    implementation(project(":errata"))
}
