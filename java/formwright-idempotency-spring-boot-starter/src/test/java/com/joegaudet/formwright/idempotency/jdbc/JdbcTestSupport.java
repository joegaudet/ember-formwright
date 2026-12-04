package com.joegaudet.formwright.idempotency.jdbc;

import com.zaxxer.hikari.HikariDataSource;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Arrays;
import org.springframework.jdbc.core.JdbcTemplate;

/** The databases of the JDBC tests: a SQLite file, and the Postgres of FW_IDEM_POSTGRES_URL. */
final class JdbcTestSupport {

  /** The Flyway migration of each vendor, in the starter. */
  static final String FLYWAY = "db/formwright/flyway/%s/R__formwright_idempotency_records.sql";

  private JdbcTestSupport() {}

  /** A pool on a SQLite file that waits for a lock, as an app with many threads needs. */
  static HikariDataSource sqlite(Path file) {
    HikariDataSource dataSource = new HikariDataSource();
    dataSource.setJdbcUrl("jdbc:sqlite:" + file + "?journal_mode=WAL&busy_timeout=30000");
    dataSource.setMaximumPoolSize(10);
    return dataSource;
  }

  /** A pool on the database of a {@code postgres://user:password@host:port/database} URL. */
  static HikariDataSource postgres(String url) {
    URI uri = URI.create(url);
    String[] user = uri.getUserInfo() == null ? new String[0] : uri.getUserInfo().split(":", 2);
    HikariDataSource dataSource = new HikariDataSource();
    dataSource.setJdbcUrl("jdbc:postgresql://" + uri.getHost() + ":" + (uri.getPort() < 0 ? 5432 : uri.getPort())
        + uri.getPath());
    if (user.length > 0) {
      dataSource.setUsername(user[0]);
    }
    if (user.length > 1) {
      dataSource.setPassword(user[1]);
    }
    dataSource.setMaximumPoolSize(20);
    return dataSource;
  }

  /** The text of the Flyway migration of a vendor. */
  static String migration(String vendor) {
    String path = FLYWAY.formatted(vendor);
    try (InputStream in = JdbcTestSupport.class.getClassLoader().getResourceAsStream(path)) {
      if (in == null) {
        throw new IllegalStateException("No migration " + path);
      }
      return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  /** Runs the migration of a vendor, with another table name. */
  static void createTable(JdbcTemplate jdbc, String vendor, String table) {
    String sql = migration(vendor).replace("idempotency_records", table);
    Arrays.stream(sql.split(";"))
        .map(statement -> statement.lines().filter(line -> !line.trim().startsWith("--")).reduce("", (a, b) -> a + "\n" + b))
        .filter(statement -> !statement.isBlank())
        .forEach(jdbc::execute);
  }
}
