// The engine: the Idempotency Protocol with no framework and no dependency. The test fixtures
// hold the store suite that each store passes.
plugins {
    `java-test-fixtures`
}

description = "The Formwright idempotency engine, the store contract and the memory store."

dependencies {
    testFixturesApi(platform("org.springframework.boot:spring-boot-dependencies:${providers.gradleProperty("springBootVersion").get()}"))
    testFixturesApi("org.junit.jupiter:junit-jupiter")
    testFixturesApi("org.assertj:assertj-core")
}
