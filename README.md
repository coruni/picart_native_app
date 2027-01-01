# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Android APK build

### GitHub Actions

Run **Actions → Android APK → Run workflow** or push to `master` or a
`v*` tag. Each run builds four separate release APKs, one each for
`armeabi-v7a`, `arm64-v8a`, `x86` and `x86_64`, sequentially in a single
job (sharing the Gradle cache), plus one universal `picart-release.aab`
for Play Store upload, and uploads the raw files (not zipped) directly
to GitHub Releases after all five builds succeed. Push a tag such as
`v1.2.3` to choose a version explicitly. Branch and manual builds increment
the patch of the highest stable tag or app.json version, whichever is higher.
The workflow writes the version and Android build number to the runner only.
Release notes use commit subjects since the previous version. To provide
curated notes, add `.github/release-notes/v1.2.3.md` for the target version.

For release signing, set the repository secret `ANDROID_SIGNING_PROPERTIES`
to the full contents of `keystore/signing.properties`. Its `storeFile`
must name the keystore in the repository's `keystore/` directory.
Without this secret, the APKs use the Expo debug key for testing only.

### Local setup

Build from the repository root after dependencies are installed:

```bash
npm install
```

The Android project uses `android/gradle.properties` to control native CPU architectures. The default value is:

```properties
reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64
```

### Windows PowerShell

Universal release APK:

```powershell
.\android\gradlew.bat -p android assembleRelease
```

arm64-v8a release APK:

```powershell
.\android\gradlew.bat -p android assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Debug APK:

```powershell
.\android\gradlew.bat -p android assembleDebug
```

### macOS / Linux

Universal release APK:

```bash
./android/gradlew -p android assembleRelease
```

arm64-v8a release APK:

```bash
./android/gradlew -p android assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Debug APK:

```bash
./android/gradlew -p android assembleDebug
```

### Output paths

Release APK:

```text
android/app/build/outputs/apk/release/app-release.apk
```

Debug APK:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### Android App Bundle

For Play Store upload:

```bash
./android/gradlew -p android bundleRelease
```

Windows PowerShell:

```powershell
.\android\gradlew.bat -p android bundleRelease
```

Output:

```text
android/app/build/outputs/bundle/release/app-release.aab
```

### EAS cloud build

Internal preview build:

```bash
npx eas-cli@latest build -p android --profile preview
```

Production build:

```bash
npx eas-cli@latest build -p android --profile production
```

Note: local release builds currently use the debug signing config from `android/app/build.gradle`. Configure a real release keystore before distributing outside internal testing.

## Push notifications

Expo Push integration lives in [`lib/push.ts`](lib/push.ts) and [`hooks/usePushNotifications.ts`](hooks/usePushNotifications.ts).
The client side is wired up; you still need to supply FCM / APNs credentials.

See [docs/push-setup.md](docs/push-setup.md) for the credentials checklist, backend contract, and how to test a push end to end.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
