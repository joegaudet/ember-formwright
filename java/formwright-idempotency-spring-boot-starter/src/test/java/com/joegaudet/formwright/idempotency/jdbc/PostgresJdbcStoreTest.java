package com.joegaudet.formwright.idempotency.jdbc;

import static org.assertj.core.api.Assertions.assertThat;

import com.joegaudet.formwright.idempotency.ClockedStoreContract;
import com.joegaudet.formwright.idempotency.FakeClock;
import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.zaxxer.hikari.HikariDataSource;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The store suite on the Postgres database of {@code FW_IDEM_POSTGRES_URL}, in a table of its own
 * that the test drops.
 */
@Tag("postgres")
class PostgresJdbcStoreTest extends ClockedStoreContract {

  private static final String TABLE = "idempotency_records_test_" + UUID.randomUUID().toString().substring(0, 8);

  private static HikariDataSource dataSource;
  private static JdbcTemplate jdbc;

  private final FakeClock clock = new FakeClock();
  private final JdbcStore store = new JdbcStore(jdbc, TABLE, clock);

  @BeforeAll
  static void createTable() {
    dataSource = JdbcTestSupport.postgres(System.getenv("FW_IDEM_POSTGRES_URL"));
    jdbc = new JdbcTemplate(dataSource);
    JdbcTestSupport.createTable(jdbc, "postgresql", TABLE);
  }

  @AfterAll
  static void dropTable() {
    jdbc.execute("DROP TABLE " + TABLE);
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
  void theStoreKnowsTheDialect() {
    assertThat(store.dialect()).isEqualTo(JdbcStore.Dialect.POSTGRESQL);
  }
}
