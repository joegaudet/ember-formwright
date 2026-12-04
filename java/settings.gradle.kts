// The Java middleware of Formwright idempotent submits. The default Spring Boot version is in
// gradle.properties. Test with another one: ./gradlew test -PspringBootVersion=3.5.16
pluginManagement {
    val springBootVersion = providers.gradleProperty("springBootVersion").get()
    plugins {
        id("org.springframework.boot") version springBootVersion
        // Publishes the core and the starter to Maven Central (release-servers.yml).
        id("com.vanniktech.maven.publish") version "0.37.0"
    }
    repositories {
        gradlePluginPortal()
        mavenCentral()
    }
}

dependencyResolutionManagement {
    repositories {
        mavenCentral()
    }
}

rootProject.name = "formwright-idempotency"

include("formwright-idempotency-core")
include("formwright-idempotency-spring-boot-starter")
include("conformance")
