# Add Errata to an Android app

Works with Compose and with views, from Android 8 (API 26). Everything below is meant to be copied, by you or by a coding agent.

## 1. Install

From [JitPack](https://jitpack.io), which builds it straight from git. In `settings.gradle.kts`:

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

In the app's `build.gradle.kts`, with a tag or the first ten characters of a commit as the version:

```kotlin
dependencies {
    implementation("com.github.ingoau:errata:COMMIT")
}
```

**While the repository is private**, JitPack needs a paid plan and its access token as `jitpackToken` in `~/.gradle/gradle.properties`. Without one, build it on your own machine instead:

```sh
git clone https://github.com/ingoau/errata
cd errata/sdk/android && ./gradlew :errata:publishToMavenLocal -Pversion=local
```

Then use `mavenLocal()` instead of JitPack, and `com.github.ingoau:errata:local`.

## 2. Add it to the app

In your `Application` class. Create one if there is none, and name it in the manifest with `android:name`.

```kotlin
import io.github.ingoau.errata.Errata

class MyApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Errata.configure(this, commit = BuildConfig.GIT_COMMIT)
    }
}
```

Fill in the commit in the app's `build.gradle.kts`. The version is found by itself.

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

Then put a switch in the app's developer settings, and open the form from wherever suits you: a button, a long press, a shake.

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

`Errata.open()` does nothing while Errata is off, so a trigger can stay in place for everyone. Ship it in release builds: it is off until someone turns the switch on. There are no ProGuard rules to add.

## 3. Try it

1. In the Errata dashboard, open or create the app's project and press **Add device**.
2. In the app, turn on the switch and open the form.
3. Scan the QR code, or paste the text below it. Then write a note and send it.

While Errata is on, the app is also in Android's share sheet. Share a screen recording to it to start a note with the recording attached, or to add it to the note you are writing.

## Good to know

- The screenshot shows the app's own windows. From Android 14 on that includes dialogs and bottom sheets.
- Logs are the app's own last 1000 Logcat lines, read when you open the form. That includes lines from before a crash.
- A note is saved on the device before it is sent. If sending fails, Android tries again when there is a network. After a restart of the device, that continues once the app is opened. Until then the form says how many notes are pending, and lists them.
- The server should use HTTPS. Android blocks plain HTTP unless the app sets `android:usesCleartextTraffic="true"`.
- It adds the `INTERNET` and `ACCESS_NETWORK_STATE` permissions, and Google's code scanner, which needs no camera permission. Google Play services downloads the scanner the first time, which can take a minute. Without Play services, paste the code instead.
