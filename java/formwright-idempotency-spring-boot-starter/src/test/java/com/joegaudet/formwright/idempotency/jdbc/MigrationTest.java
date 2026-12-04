package com.joegaudet.formwright.idempotency.jdbc;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import com.joegaudet.formwright.idempotency.Claim;
import com.joegaudet.formwright.idempotency.Header;
import com.joegaudet.formwright.idempotency.SavedResponse;
import com.zaxxer.hikari.HikariDataSource;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import liquibase.integration.spring.SpringLiquibase;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.DefaultResourceLoader;
import org.springframework.jdbc.core.JdbcTemplate;

/** The Flyway files and the Liquibase changelog make a table that the store can use. */
class MigrationTest {

  private static final String KEY = "a".repeat(64);
  private static final String PRINT = "b".repeat(64);

  @TempDir
  Path folder;

  @Test
  void theFlywayFileOfSqliteMakesTheTable() throws Exception {
    try (HikariDataSource dataSource = JdbcTestSupport.sqlite(folder.resolve("flyway.db"))) {
      flyway(dataSource, "sqlite", null);
      flyway(dataSource, "sqlite", null);
      assertTheStoreWorks(new JdbcTemplate(dataSource), JdbcStore.DEFAULT_TABLE);
    }
  }

  @Test
  void theLiquibaseChangelogMakesTheTableInSqlite() throws Exception {
    try (HikariDataSource dataSource = JdbcTestSupport.sqlite(folder.resolve("liquibase.db"))) {
      liquibase(dataSource, null);
      liquibase(dataSource, null);
      assertTheStoreWorks(new JdbcTemplate(dataSource), JdbcStore.DEFAULT_TABLE);
    }
  }

  @Test
  @Tag("postgres")
  void theFlywayFileOfPostgresqlMakesTheTable() throws Exception {
    inSchema((dataSource, schema) -> {
      flyway(dataSource, "postgresql", schema);
      assertTheStoreWorks(new JdbcTemplate(dataSource), schema + "." + JdbcStore.DEFAULT_TABLE);
    });
  }

  @Test
  @Tag("postgres")
  void theLiquibaseChangelogMakesTheTableInPostgresql() throws Exception {
    inSchema((dataSource, schema) -> {
      liquibase(dataSource, schema);
      assertTheStoreWorks(new JdbcTemplate(dataSource), schema + "." + JdbcStore.DEFAULT_TABLE);
    });
  }

  private interface SchemaTest {
    void run(DataSource dataSource, String schema) throws Exception;
  }

  private static void inSchema(SchemaTest test) throws Exception {
    String schema = "fw_idem_test_" + UUID.randomUUID().toString().substring(0, 8);
    try (HikariDataSource dataSource = JdbcTestSupport.postgres(System.getenv("FW_IDEM_POSTGRES_URL"))) {
      JdbcTemplate jdbc = new JdbcTemplate(dataSource);
      jdbc.execute("CREATE SCHEMA " + schema);
      try {
        test.run(dataSource, schema);
      } finally {
        jdbc.execute("DROP SCHEMA " + schema + " CASCADE");
      }
    }
  }

  private static void flyway(DataSource dataSource, String vendor, String schema) {
    var configuration = Flyway.configure().dataSource(dataSource).locations("classpath:db/formwright/flyway/" + vendor);
    if (schema != null) {
      configuration.schemas(schema);
    }
    configuration.load().migrate();
  }

  private static void liquibase(DataSource dataSource, String schema) throws Exception {
    SpringLiquibase liquibase = new SpringLiquibase();
    liquibase.setDataSource(dataSource);
    liquibase.setResourceLoader(new DefaultResourceLoader());
    liquibase.setChangeLog("classpath:db/formwright/liquibase/idempotency-records.xml");
    if (schema != null) {
      liquibase.setDefaultSchema(schema);
    }
    liquibase.afterPropertiesSet();
  }

  private static void assertTheStoreWorks(JdbcTemplate jdbc, String table) {
    JdbcStore store = new JdbcStore(jdbc, table, Clock.systemUTC());
    SavedResponse response = new SavedResponse(201, List.of(new Header("location", "/orders/41")),
        "{\"id\":41}".getBytes(UTF_8));
    Claim.Claimed claimed = (Claim.Claimed) store.claim(KEY, PRINT, Duration.ofSeconds(60));
    store.complete(KEY, claimed.token(), response, Duration.ofHours(1));
    assertThat(store.claim(KEY, PRINT, Duration.ofSeconds(60))).isEqualTo(new Claim.Completed(PRINT, response));
  }
}
