// The Spring Boot starter: the servlet filter, its auto-configuration, @Idempotent, and the Redis
// and JDBC stores. The app brings Spring Boot, so each Spring dependency is compileOnly.
description = "The Formwright idempotency middleware for Spring Boot: a servlet filter and three stores."

val springBootVersion = providers.gradleProperty("springBootVersion").get()
val bootMajor = springBootVersion.substringBefore('.').toInt()

dependencies {
    api(project(":formwright-idempotency-core"))
    implementation("org.slf4j:slf4j-api")

    compileOnly("org.springframework.boot:spring-boot-autoconfigure")
    compileOnly("org.springframework:spring-webmvc")
    compileOnly("jakarta.servlet:jakarta.servlet-api")
    compileOnly("org.springframework.data:spring-data-redis")
    compileOnly("org.springframework:spring-jdbc")
    compileOnly("org.springframework.security:spring-security-core")
    annotationProcessor("org.springframework.boot:spring-boot-configuration-processor")

    testImplementation(testFixtures(project(":formwright-idempotency-core")))
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.boot:spring-boot-starter-data-redis")
    testImplementation("org.springframework.boot:spring-boot-starter-jdbc")
    testImplementation("org.springframework.boot:spring-boot-starter-security")
    testImplementation("org.xerial:sqlite-jdbc")
    testImplementation("org.postgresql:postgresql")
    testImplementation("org.flywaydb:flyway-core")
    testImplementation("org.flywaydb:flyway-database-postgresql")
    testImplementation("org.liquibase:liquibase-core")
    if (bootMajor >= 4) {
        testImplementation("org.springframework.boot:spring-boot-starter-webmvc")
        testImplementation("org.springframework.boot:spring-boot-flyway")
    } else {
        testImplementation("org.springframework.boot:spring-boot-starter-web")
    }
}

// The tests of the Redis store and of Postgres need a running server. They run when the URL is
// set (see CI.md), and the build names the tags that it leaves out.
tasks.withType<Test>().configureEach {
    val missing = listOf("redis" to "FW_IDEM_REDIS_URL", "postgres" to "FW_IDEM_POSTGRES_URL")
        .filter { System.getenv(it.second).isNullOrEmpty() }
    useJUnitPlatform {
        excludeTags(*missing.map { it.first }.toTypedArray())
    }
    if (missing.isNotEmpty()) {
        doFirst {
            logger.lifecycle("Not run: the tests tagged ${missing.joinToString { "${it.first} (set ${it.second})" }}")
        }
    }
}
