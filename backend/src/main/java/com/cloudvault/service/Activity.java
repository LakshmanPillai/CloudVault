package com.cloudvault.service;

import com.cloudvault.exception.Problem;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.*;

@Service
public class Activity {
  private final JdbcTemplate db;

  public Activity(JdbcTemplate db) {
    this.db = db;
  }

  public enum Category {
    Security,
    Files,
    Sharing,
    Requests,
    Vault
  }

  public record Event(
      long id, Instant created, String category, String action, String detail, String client) {}

  public record Filter(Category category, Instant from, Instant to, String q) {}

  public record Timeline(List<Event> events, boolean more) {}

  private String client() {
    if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes context))
      return "Unknown device";
    String ua = Objects.toString(context.getRequest().getHeader("User-Agent"), "");
    String browser =
        ua.contains("Edg")
            ? "Edge"
            : ua.contains("Firefox/") || ua.contains("FxiOS/")
                ? "Firefox"
                : ua.contains("Chrome/") || ua.contains("CriOS/")
                    ? "Chrome"
                    : ua.contains("Safari/") ? "Safari" : "Unknown browser";
    String os =
        ua.contains("Android")
            ? "Android"
            : ua.contains("iPhone")
                ? "iPhone"
                : ua.contains("iPad")
                    ? "iPad"
                    : ua.contains("Windows")
                        ? "Windows"
                        : ua.contains("Macintosh")
                            ? "macOS"
                            : ua.contains("Linux") ? "Linux" : "Unknown device";
    return browser + " · " + os;
  }

  // Only fixed action labels and ordinary display names belong here. Never pass request bodies or
  // URLs.
  public void record(UUID owner, Category category, String action, String detail) {
    db.update(
        "insert into activity_events(owner_id,category,action,detail,client) values(?,?,?,?,?)",
        owner,
        category.name(),
        action,
        detail.replaceAll("[\\p{Cc}\\p{Cf}]", ""),
        client());
  }

  private List<Event> find(UUID owner, Filter filter, int offset, int limit) {
    String sql = "select * from activity_events where owner_id=?";
    List<Object> args = new ArrayList<>();
    args.add(owner);
    if (filter.category() != null) {
      sql += " and category=?";
      args.add(filter.category().name());
    }
    if (filter.from() != null) {
      sql += " and created_at>=?";
      args.add(Timestamp.from(filter.from()));
    }
    if (filter.to() != null) {
      sql += " and created_at<?";
      args.add(Timestamp.from(filter.to()));
    }
    if (filter.q() != null && !filter.q().isBlank()) {
      if (filter.q().length() > 120) throw Problem.invalid("Use up to 120 characters.");
      sql += " and strpos(lower(concat_ws(' ',action,detail,client,category)),lower(?))>0";
      args.add(filter.q().strip());
    }
    args.add(limit);
    args.add(offset);
    return db.query(
        sql + " order by created_at desc,id desc limit ? offset ?",
        (rs, n) ->
            new Event(
                rs.getLong("id"),
                rs.getTimestamp("created_at").toInstant(),
                rs.getString("category"),
                rs.getString("action"),
                rs.getString("detail"),
                rs.getString("client")),
        args.toArray());
  }

  public Timeline timeline(UUID owner, Filter filter, int page) {
    if (page < 0 || page > 1000000) throw Problem.invalid("Invalid page.");
    var rows = find(owner, filter, page * 25, 26);
    return new Timeline(rows.stream().limit(25).toList(), rows.size() > 25);
  }

  private static String cell(String value) {
    if (value.matches("(?s)^[\\p{Z}\\s]*[=+@\\-＝＋＠－].*")) value = "'" + value;
    return "\"" + value.replace("\"", "\"\"") + "\"";
  }

  public String csv(UUID owner, Filter filter) {
    var rows = find(owner, filter, 0, 10001);
    if (rows.size() > 10000) throw Problem.invalid("Narrow your export to 10,000 events or fewer.");
    StringBuilder out = new StringBuilder("Time (UTC),Category,Event,Detail,Device\r\n");
    for (var row : rows)
      out.append(
              List.of(
                      row.created().toString(),
                      row.category(),
                      row.action(),
                      row.detail(),
                      row.client())
                  .stream()
                  .map(Activity::cell)
                  .collect(Collectors.joining(",")))
          .append("\r\n");
    return out.toString();
  }
}
