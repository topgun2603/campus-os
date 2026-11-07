import groovy.json.JsonSlurper
import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "com.lurasoftwaresolutions.learn"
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
        applicationId = "com.lurasoftwaresolutions.learn"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // The Learn app (S4-MOB-07, ADR-0025): its own project and Play listing.
    // resValue is how a flavor names its launcher; declared rather than left
    // to a default that newer Android Gradle Plugins turn off.
    buildFeatures {
        resValues = true
    }

    flavorDimensions += "app"
    productFlavors {
        // The launcher name is a placeholder until the owner names the app.
        // Its mark is src/learn/res/values/brand.xml.
        create("learn") {
            dimension = "app"
            applicationId = "com.lurasoftwaresolutions.learn"
            resValue("string", "app_name", "Learn")
            signingConfig = signingConfigs.getByName("debug")
        }

        // A white-label customer's app (S4-MOB-15, ADR-0026): one flavor per
        // apps/learn_app/brands/<key>.json, which scripts/white-label-app.mjs
        // writes from the customer's brand record. Same code, its own
        // application id, launcher name and mark - never a fork. The mark's
        // colours and glyph are resValues here, so a customer needs no res
        // folder of their own.
        whiteLabelBrands().forEach { brand ->
            create(brand.key) {
                dimension = "app"
                applicationId = brand.applicationId
                resValue("string", "app_name", brand.appName)
                resValue("color", "cos_brand_ink", brand.ink)
                resValue("color", "cos_brand_mark", brand.mark)
                resValue("string", "cos_brand_glyph", brand.glyph)
                // The customer's upload key when brands/<key>.keystore.properties
                // is on this machine (never committed); the debug key otherwise,
                // which Play refuses - the script says which it used.
                signingConfig = whiteLabelSigning(brand.key) ?: signingConfigs.getByName("debug")
            }
        }
    }

    // Each flavor names its own signing config: a build type that set one
    // would override them all.
}

/** One white-label customer, from brands/<key>.json. */
data class WhiteLabelBrand(
    val key: String,
    val applicationId: String,
    val appName: String,
    val ink: String,
    val mark: String,
    val glyph: String,
)

fun whiteLabelBrands(): List<WhiteLabelBrand> {
    val dir = rootProject.file("../brands")
    val files = dir.listFiles { f -> f.isFile && f.name.endsWith(".json") }?.sortedBy { it.name } ?: return emptyList()
    return files.map { f ->
        @Suppress("UNCHECKED_CAST")
        val json = JsonSlurper().parse(f) as Map<String, Any?>
        fun field(name: String): String =
            (json[name] as? String)?.takeIf { it.isNotBlank() }
                ?: throw GradleException("${f.name} has no $name. Write it with scripts/white-label-app.mjs.")
        val key = field("key")
        if (key != f.name.removeSuffix(".json")) throw GradleException("${f.name} names the key $key.")
        WhiteLabelBrand(
            key = key,
            applicationId = field("applicationId"),
            appName = field("COS_APP_NAME"),
            ink = field("COS_BRAND_DEEP"),
            mark = field("COS_BRAND_CTA"),
            glyph = field("glyph"),
        )
    }
}

fun whiteLabelSigning(key: String): com.android.build.api.dsl.ApkSigningConfig? {
    val file = rootProject.file("../brands/$key.keystore.properties")
    if (!file.exists()) return null
    val props = Properties().apply { file.inputStream().use { load(it) } }
    return android.signingConfigs.create(key) {
        storeFile = rootProject.file("../brands/${props.getProperty("storeFile")}")
        storePassword = props.getProperty("storePassword")
        keyAlias = props.getProperty("keyAlias")
        keyPassword = props.getProperty("keyPassword")
    }
}

flutter {
    source = "../.."
}
