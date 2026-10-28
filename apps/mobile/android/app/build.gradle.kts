plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "in.aischool.ai_school_mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        // Replaced per flavor below. This one is never shipped.
        applicationId = "in.aischool.ai_school_mobile"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // The three apps. Each is its own Play Store listing, so each has its own
    // application id - and they can sit on one phone side by side, which is
    // the case for a teacher who is also a parent.
    //
    // The names must match lib/src/flavor.dart: Flutter passes `--flavor` to
    // Dart as `appFlavor`, and Flavor.fromName refuses one it does not know.
    // resValue is how each flavor names its launcher icon; declared rather
    // than left to a default that newer Android Gradle Plugins turn off.
    buildFeatures {
        resValues = true
    }

    flavorDimensions += "app"
    productFlavors {
        create("parent") {
            dimension = "app"
            applicationId = "in.aischool.parent"
            resValue("string", "app_name", "AI School Parent")
        }
        create("student") {
            dimension = "app"
            applicationId = "in.aischool.student"
            resValue("string", "app_name", "AI School Student")
        }
        create("teacher") {
            dimension = "app"
            applicationId = "in.aischool.teacher"
            resValue("string", "app_name", "AI School Teacher")
        }
        // The learning app on its own (S3-MOB-20). Its own Play listing, so its
        // own id; the launcher name is a placeholder until the owner names it.
        create("learn") {
            dimension = "app"
            applicationId = "in.aischool.learn"
            resValue("string", "app_name", "Learn")
        }
    }

    buildTypes {
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

flutter {
    source = "../.."
}
