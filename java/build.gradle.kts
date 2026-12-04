// Shared settings of each module: Java 21, the Spring Boot dependency versions, and JUnit 5.
val springBootVersion = providers.gradleProperty("springBootVersion").get()
val vectors = layout.projectDirectory.dir("../protocol/vectors").asFile.canonicalPath

// The build output goes to dist/, not build/: the repository ignores each dist/ folder (git,
// Prettier and ESLint), so `pnpm format:check` does not read the test reports.
allprojects {
    layout.buildDirectory.set(layout.projectDirectory.dir("dist"))
}

subprojects {
    apply(plugin = "java-library")

    group = "com.joegaudet.formwright"
    version = "0.1.0"

    extensions.configure<JavaPluginExtension> {
        withSourcesJar()
    }

    tasks.withType<JavaCompile>().configureEach {
        options.release.set(21)
        options.encoding = "UTF-8"
        // Each lint warning fails the build. "processing" only says that the configuration
        // processor reads @ConfigurationProperties and leaves the other annotations to Spring.
        options.compilerArgs.addAll(listOf("-parameters", "-Xlint:all,-processing", "-Werror"))
    }

    val bom = dependencies.platform("org.springframework.boot:spring-boot-dependencies:$springBootVersion")
    listOf("implementation", "compileOnly", "annotationProcessor", "testImplementation").forEach {
        dependencies.add(it, bom)
    }
    dependencies {
        "testImplementation"("org.junit.jupiter:junit-jupiter")
        "testImplementation"("org.assertj:assertj-core")
        "testRuntimeOnly"("org.junit.platform:junit-platform-launcher")
    }

    tasks.withType<Test>().configureEach {
        useJUnitPlatform()
        systemProperty("formwright.vectors", vectors)
        testLogging {
            events("failed")
            exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
        }
    }
}
