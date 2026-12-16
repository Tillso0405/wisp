plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Version kommt vom Release-Tag (./gradlew -PwispVersion=2.0.0). versionCode wächst mit der Version: 2.0.0 -> 20000.
val wispVersion: String = (project.findProperty("wispVersion") as String?) ?: "2.0.0"
val vParts = wispVersion.split(".").map { it.toIntOrNull() ?: 0 } + listOf(0, 0, 0)

android {
    namespace = "app.wisp.browser"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.wisp.browser"
        minSdk = 26
        targetSdk = 35
        versionCode = vParts[0] * 10000 + vParts[1] * 100 + vParts[2]
        versionName = wispVersion
    }

    // Release-Signatur nur, wenn CI den Schlüssel bereitstellt. Ohne Schlüssel entsteht nur ein Debug-Build.
    val keystorePath = System.getenv("WISP_KEYSTORE")
    if (keystorePath != null) {
        signingConfigs {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("WISP_KEYSTORE_PASSWORD")
                keyAlias = "wisp"
                keyPassword = System.getenv("WISP_KEYSTORE_PASSWORD")
                storeType = "pkcs12"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
    }
    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
