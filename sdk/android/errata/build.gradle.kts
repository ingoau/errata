plugins {
    id("com.android.library")
    `maven-publish`
}

// JitPack passes these in. They only matter for publishing.
group = providers.gradleProperty("group").getOrElse("com.github.ingoau")
version = providers.gradleProperty("version").getOrElse("dev")

android {
    namespace = "io.github.ingoau.errata"
    compileSdk = 36
    defaultConfig {
        minSdk = 26
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    publishing {
        singleVariant("release") {
            withSourcesJar()
        }
    }
}

dependencies {
    // Scans QR codes in Google Play services' own screen, so apps need no camera permission.
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    testImplementation("junit:junit:4.13.2")
}

afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                from(components["release"])
                artifactId = "errata"
            }
        }
    }
}
