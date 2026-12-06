package com.joegaudet.formwright.idempotency.jdbc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.joegaudet.formwright.idempotency.Claim;
import com.joegaudet.formwright.idempotency.ClockedStoreContract;
import com.joegaudet.formwright.idempotency.FakeClock;
import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.zaxxer.hikari.HikariDataSource;
import java.nio.file.Path;
import java.time.Duration;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;

/** The store suite on a SQLite file, with the table of the SQLite migration. */
class SqliteJdbcStoreTest extends ClockedStoreContract {

  @TempDir
  static Path folder;

  private static HikariDataSource dataSource;
  private static JdbcTemplate jdbc;

  private final FakeClock clock = new FakeClock();
  private final JdbcStore store = new JdbcStore(jdbc, JdbcStore.DEFAULT_TABLE, clock);

  @BeforeAll
  static void createTable() {
    dataSource = JdbcTestSupport.sqlite(folder.resolve("store.db"));
    jdbc = new JdbcTemplate(dataSource);
    JdbcTestSupport.createTable(jdbc, "sqlite", JdbcStore.DEFAULT_TABLE);
  }

  @AfterAll
  static void close() {
    dataSource.close();
  }

  @Override
  protected IdempotencyStore store() {
    return store;
  }

  @Override
  protected FakeClock clock() {
    return clock;
  }

  @Test
  void deleteExpiredDropsOnlyExpiredRecords() {
    String expired = newKey();
    String live = newKey();
    store.claim(expired, PRINT, Duration.ofSeconds(1));
    store.claim(live, PRINT, Duration.ofSeconds(60));
    clock.advance(Duration.ofSeconds(2));
    store.deleteExpired();
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM idempotency_records WHERE store_key = ?", Integer.class, expired))
        .isZero();
    assertThat(store.claim(live, PRINT, Duration.ofSeconds(60))).isEqualTo(new Claim.InFlight(PRINT));
  }

  @Test
  void aTableNameMustBeAnIdentifier() {
    assertThatThrownBy(() -> new JdbcStore(jdbc, "records; DROP TABLE x", clock))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void theStoreKnowsTheDialect() {
    assertThat(store.dialect()).isEqualTo(JdbcStore.Dialect.SQLITE);
  }
}
