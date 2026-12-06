// The conformance app of the starter (FR-10 of the protocol), for `pnpm conformance`. One jar
// serves the memory, Redis and SQL variants: `java -jar <jar> <port> memory|redis|sql`.
plugins {
    id("org.springframework.boot")
}

description = "The conformance app of the Formwright idempotency starter."

val springBootVersion = providers.gradleProperty("springBootVersion").get()
val bootMajor = springBootVersion.substringBefore('.').toInt()

dependencies {
    implementation(project(":formwright-idempotency-spring-boot-starter"))
    implementation("org.springframework.boot:spring-boot-starter-data-redis")
    implementation("org.springframework.boot:spring-boot-starter-jdbc")
    runtimeOnly("org.flywaydb:flyway-database-postgresql")
    runtimeOnly("org.postgresql:postgresql")
    if (bootMajor >= 4) {
        implementation("org.springframework.boot:spring-boot-starter-webmvc")
        implementation("org.springframework.boot:spring-boot-starter-flyway")
    } else {
        implementation("org.springframework.boot:spring-boot-starter-web")
        implementation("org.flywaydb:flyway-core")
    }
}

tasks.named<org.springframework.boot.gradle.tasks.bundling.BootJar>("bootJar") {
    archiveFileName.set("formwright-idempotency-conformance.jar")
}

tasks.named<Jar>("jar") {
    enabled = false
}

// FW-2 of the plan: a multipart POST of 10 MiB with and with no key. It prints the numbers.
tasks.register<JavaExec>("fw2") {
    description = "Measures one multipart POST of 10 MiB with and with no Idempotency-Key (FW-2)."
    classpath = sourceSets["main"].runtimeClasspath
    mainClass.set("com.joegaudet.formwright.idempotency.fw2.Fw2Measurement")
    jvmArgs("-Xmx1g", "-XX:+UseG1GC")
}
