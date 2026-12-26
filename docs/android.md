# Add Errata to an Android app

Works with Compose and Views on Android 8 (API 26) and newer. The snippets below can be copied directly or handed to a coding agent.

## 1. Install

Install from [JitPack](https://jitpack.io), which builds directly from git. In `settings.gradle.kts`:

```kotlin
dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
        maven("https://jitpack.io") {
            // Only needed while the repository is private. See below.
            credentials.username = providers.gradleProperty("jitpackToken").getOrElse("")
            content { includeGroup("com.github.ingoau") }
        }
    }
}
```

In your app's `build.gradle.kts`, using a tag or the first 10 characters of a commit as the version:

```kotlin
dependencies {
    implementation("com.github.ingoau:errata:COMMIT")
}
```

**While the repository is private**, JitPack requires a paid plan and your JitPack access token set as `jitpackToken` in `~/.gradle/gradle.properties`. Otherwise, publish to Maven Local instead:

```sh
git clone https://github.com/ingoau/errata
cd errata/sdk/android && ./gradlew :errata:publishToMavenLocal -Pversion=local
```

Then replace JitPack with `mavenLocal()` and use `com.github.ingoau:errata:local`.

## 2. Add it to the app

Call `Errata.configure()` in your `Application` class (create one and register it with `android:name` in the manifest if needed):

```kotlin
import io.github.ingoau.errata.Errata

class MyApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Errata.configure(this, commit = BuildConfig.GIT_COMMIT)
    }
}
```

Inject the git commit in your app's `build.gradle.kts`. The app version is read automatically.

```kotlin
val commit = providers.exec { commandLine("git", "rev-parse", "--short", "HEAD") }
    .standardOutput.asText.map { it.trim() }

android {
    defaultConfig {
        buildConfigField("String", "GIT_COMMIT", "\"${commit.get()}\"")
    }
    buildFeatures {
        buildConfig = true
    }
}
```

Add a toggle in developer settings and trigger `Errata.open()` however you like (a button, long press or shake):

```kotlin
val context = LocalContext.current
val activity = LocalActivity.current
var on by remember { mutableStateOf(Errata.isEnabled(context)) }

Switch(checked = on, onCheckedChange = { on = it; Errata.setEnabled(context, it) })

Button(onClick = {
    Errata.open(
        activity!!,
        // All of these are optional. Pass whatever helps to understand a bug later.
        data = JSONObject().put("userId", userId),
        logs = listOf(LogEntry(System.currentTimeMillis(), "info", "From your own logger")),
        screen = currentRoute, // Defaults to the activity's name
    )
}) { Text("Write a note") }
```

Errata is off by default until someone turns it on, and `Errata.open()` does nothing while it is off, so it is safe to ship in release builds. No ProGuard rules are needed.

## 3. Try it

1. In the Errata dashboard, open or create the project and click **Add device**.
2. In your app, turn on Errata and open the note form.
3. Scan the QR code or paste the connection code, then write and send a note.

While Errata is on, your app appears in Android's share sheet. Share a screen recording to start a new note with it attached, or add it to an open draft. On Android 12 and newer, you can also paste an image into the note.

## Good to know

- Screenshots capture the app's own windows, including dialogs and bottom sheets on Android 14 and newer.
- Logs include the app's last 1000 Logcat lines at the time you open the form, including lines from before a crash.
- Notes are saved on the device before sending. Failed sends retry automatically when a network is available (and resume on app launch after a reboot). Pending notes appear in the form, where you can retry or delete them.
- Use HTTPS for the server. Android blocks plain HTTP unless the app sets `android:usesCleartextTraffic="true"`.
- The library adds `INTERNET` and `ACCESS_NETWORK_STATE` permissions and Google's code scanner (no camera permission needed). Google Play services downloads the scanner on first use, which can take a minute. Without Play services, paste the connection code instead.
