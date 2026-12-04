package com.joegaudet.formwright.idempotency.jdbc;

import com.joegaudet.formwright.idempotency.Claim;
import com.joegaudet.formwright.idempotency.Header;
import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.joegaudet.formwright.idempotency.Json;
import com.joegaudet.formwright.idempotency.SavedResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * A store in a SQL table, through a Spring {@link JdbcTemplate}. The table is {@code
 * idempotency_records} (the Flyway and Liquibase files of this starter make it). A claim is one
 * {@code INSERT ... ON CONFLICT DO UPDATE ... WHERE expires_at < now}, so it is atomic. The column
 * {@code expires_at} holds epoch milliseconds: the lock expiry while the request runs, and the
 * record expiry after it completes.
 *
 * <p>The store works with PostgreSQL and SQLite. Expired records stay in the table until a claim of
 * the same key replaces them. Call {@link #deleteExpired()} from a scheduled job to remove them.
 */
public final class JdbcStore implements IdempotencyStore {

  /** The table name when you give none. */
  public static final String DEFAULT_TABLE = "idempotency_records";

  /** The SQL dialects that the store knows. */
  public enum Dialect {
    /** PostgreSQL 9.5 or later. */
    POSTGRESQL,
    /** SQLite 3.24 or later. */
    SQLITE;

    static Dialect of(String productName) {
      String name = productName.toLowerCase(Locale.ROOT);
      if (name.contains("postgres")) {
        return POSTGRESQL;
      }
      if (name.contains("sqlite")) {
        return SQLITE;
      }
      throw new IllegalArgumentException("The JDBC store supports PostgreSQL and SQLite, not " + productName);
    }
  }

  private static final Pattern IDENTIFIER = Pattern.compile("[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)?");
  private static final int CLAIM_ATTEMPTS = 5;
  private static final String IN_FLIGHT = "in-flight";
  private static final String COMPLETED = "completed";

  private record Row(String fingerprint, String state, Integer status, String headers, byte[] body) {}

  private final JdbcTemplate jdbc;
  private final Clock clock;
  private final Dialect dialect;
  private final String claimSql;
  private final String selectSql;
  private final String completeSql;
  private final String releaseSql;
  private final String deleteExpiredSql;

  /**
   * A store on the table {@value #DEFAULT_TABLE}.
   *
   * @param jdbc the template
   */
  public JdbcStore(JdbcTemplate jdbc) {
    this(jdbc, DEFAULT_TABLE, Clock.systemUTC());
  }

  /**
   * A store on a table of your choice. The store reads the dialect from the database.
   *
   * @param jdbc the template
   * @param table the table name, optionally with a schema ({@code schema.table})
   * @param clock the clock that gives the time of the expiry columns
   */
  public JdbcStore(JdbcTemplate jdbc, String table, Clock clock) {
    if (!IDENTIFIER.matcher(table).matches()) {
      throw new IllegalArgumentException("The table name must be an SQL identifier: " + table);
    }
    this.jdbc = jdbc;
    this.clock = clock;
    String productName = jdbc.execute((ConnectionCallback<String>) c -> c.getMetaData().getDatabaseProductName());
    this.dialect = Dialect.of(productName == null ? "" : productName);
    this.claimSql = "INSERT INTO " + table
        + " AS r (store_key, fingerprint, state, token, status, headers, body, expires_at)"
        + " VALUES (?, ?, '" + IN_FLIGHT + "', ?, NULL, '[]', NULL, ?)"
        + " ON CONFLICT (store_key) DO UPDATE SET fingerprint = excluded.fingerprint, state = excluded.state,"
        + " token = excluded.token, status = NULL, headers = excluded.headers, body = NULL,"
        + " expires_at = excluded.expires_at WHERE r.expires_at < ?";
    this.selectSql = "SELECT fingerprint, state, status, headers, body FROM " + table + " WHERE store_key = ?";
    this.completeSql = "UPDATE " + table + " SET state = '" + COMPLETED + "', status = ?, headers = ?, body = ?,"
        + " expires_at = ? WHERE store_key = ? AND token = ? AND state = '" + IN_FLIGHT + "'";
    this.releaseSql = "DELETE FROM " + table + " WHERE store_key = ? AND token = ? AND state = '" + IN_FLIGHT + "'";
    this.deleteExpiredSql = "DELETE FROM " + table + " WHERE expires_at < ?";
  }

  /**
   * The dialect of the database.
   *
   * @return the dialect
   */
  public Dialect dialect() {
    return dialect;
  }

  @Override
  public Claim claim(String storeKey, String fingerprint, Duration lockTimeout) {
    for (int attempt = 0; attempt < CLAIM_ATTEMPTS; attempt++) {
      long now = clock.millis();
      String token = UUID.randomUUID().toString();
      if (jdbc.update(claimSql, storeKey, fingerprint, token, now + lockTimeout.toMillis(), now) == 1) {
        return new Claim.Claimed(token);
      }
      List<Row> rows = jdbc.query(selectSql, (result, index) -> {
        int status = result.getInt("status");
        return new Row(result.getString("fingerprint"), result.getString("state"),
            result.wasNull() ? null : status, result.getString("headers"), result.getBytes("body"));
      }, storeKey);
      if (!rows.isEmpty()) {
        return read(rows.getFirst());
      }
    }
    throw new IllegalStateException("The record changed " + CLAIM_ATTEMPTS + " times during a claim");
  }

  @Override
  public void complete(String storeKey, String token, SavedResponse response, Duration ttl) {
    List<List<String>> headers = new ArrayList<>();
    for (Header header : response.headers()) {
      headers.add(List.of(header.name(), header.value()));
    }
    jdbc.update(completeSql, response.status(), Json.write(headers), response.body(),
        clock.millis() + ttl.toMillis(), storeKey, token);
  }

  @Override
  public void release(String storeKey, String token) {
    jdbc.update(releaseSql, storeKey, token);
  }

  /**
   * Deletes each record that expired.
   *
   * @return the number of deleted records
   */
  public int deleteExpired() {
    return jdbc.update(deleteExpiredSql, clock.millis());
  }

  private static Claim read(Row row) {
    String fingerprint = row.fingerprint().trim();
    if (!COMPLETED.equals(row.state())) {
      return new Claim.InFlight(fingerprint);
    }
    List<Header> headers = new ArrayList<>();
    if (Json.parse(row.headers()) instanceof List<?> pairs) {
      for (Object pair : pairs) {
        if (pair instanceof List<?> list && list.size() == 2
            && list.get(0) instanceof String name && list.get(1) instanceof String value) {
          headers.add(new Header(name, value));
        }
      }
    }
    return new Claim.Completed(fingerprint, new SavedResponse(row.status() == null ? 0 : row.status(), headers,
        row.body() == null ? new byte[0] : row.body()));
  }
}
