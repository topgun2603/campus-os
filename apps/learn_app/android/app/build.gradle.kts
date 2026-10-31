plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "in.aischool.learn"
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
        applicationId = "in.aischool.learn"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // The Learn app (S4-MOB-07, ADR-0025): its own project and Play listing.
    // One flavor today, named as lib/main.dart runs it; a white-label build
    // per customer adds its own beside it (S4-MOB-15), each with its own
    // application id, name and brand.xml. resValue is how a flavor names its
    // launcher; declared rather than left to a default that newer Android
    // Gradle Plugins turn off.
    buildFeatures {
        resValues = true
    }

    flavorDimensions += "app"
    productFlavors {
        // The launcher name is a placeholder until the owner names the app.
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
