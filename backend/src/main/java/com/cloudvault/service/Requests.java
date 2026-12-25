package com.cloudvault.service;

import com.cloudvault.config.Settings;
import com.cloudvault.exception.Problem;
import com.cloudvault.repository.*;
import com.cloudvault.security.Tokens;
import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
@Transactional
public class Requests {
  private final Accounts accounts;
  private final Items items;
  private final JdbcTemplate db;
  private final Drive drive;
  private final Settings settings;
  private final LinkPasswords passwords;
  private final Activity activity;

  public Requests(
      Accounts accounts,
      Items items,
      JdbcTemplate db,
      Drive drive,
      Settings settings,
      LinkPasswords passwords,
      Activity activity) {
    this.activity = activity;
    this.accounts = accounts;
    this.items = items;
    this.db = db;
    this.drive = drive;
    this.settings = settings;
    this.passwords = passwords;
  }

  public record Create(
      @NotBlank @Size(max = 100) String title,
      @NotNull @Size(max = 800) String description,
      @NotNull UUID folderId,
      @NotNull @Future Instant expires,
      @Positive long maxBytes,
      @NotEmpty Set<@NotBlank String> allowed,
      @Min(1) @Max(500) int maximum,
      String password) {}

  public record PublicInfo(
      String title,
      String description,
      Instant expires,
      long maxBytes,
      Set<String> allowed,
      boolean protectedByPassword) {}

  public record View(
      UUID id, UUID folderId, PublicInfo info, int maximum, int submissions, String status) {}

  public record Submission(UUID id, String filename, long bytes, Instant created) {}

  private record Grant(UUID owner, String passwordHash, View view) {}

  private static final String SELECT =
      """
      select r.*, (i.id is not null and i.deleted_at is null and i.folder) as available
      from file_requests r left join items i on i.id=r.folder_id and i.owner_id=r.owner_id
      """;

  private List<Grant> select(String where, Object... params) {
    return db.query(
        SELECT + where,
        (rs, n) -> {
          String hash = rs.getString("password_hash");
          int max = rs.getInt("maximum"), count = rs.getInt("submissions");
          Instant expires = rs.getTimestamp("expires_at").toInstant();
          String state =
              rs.getTimestamp("revoked_at") != null
                  ? "Revoked"
                  : !expires.isAfter(Instant.now())
                      ? "Expired"
                      : count >= max
                          ? "Full"
                          : !rs.getBoolean("available")
                              ? "Unavailable"
                              : rs.getBoolean("active") ? "Active" : "Paused";
          PublicInfo info =
              new PublicInfo(
                  rs.getString("title"),
                  rs.getString("description"),
                  expires,
                  rs.getLong("max_bytes"),
                  new LinkedHashSet<>(Arrays.asList(rs.getString("allowed").split(","))),
                  hash != null);
          return new Grant(
              rs.getObject("owner_id", UUID.class),
              hash,
              new View(
                  rs.getObject("id", UUID.class),
                  rs.getObject("folder_id", UUID.class),
                  info,
                  max,
                  count,
                  state));
        },
        params);
  }

  public List<View> list(UUID owner) {
    return select("where r.owner_id=? order by r.created_at desc", owner).stream()
        .map(Grant::view)
        .toList();
  }

  public String create(UUID owner, Create options) {
    accounts.lock(owner).orElseThrow(Problem::unauthorized);
    if (items
        .findByIdAndOwnerId(options.folderId(), owner)
        .filter(f -> f.folder && f.deletedAt == null)
        .isEmpty()) throw Problem.missing();
    if (options.maxBytes() > settings.upload()
        || options.expires().isAfter(Instant.now().plus(Duration.ofDays(365)))
        || !IncomingFiles.TYPES.containsAll(options.allowed()))
      throw Problem.invalid("Check the file limit, types and expiration date.");
    if (db.queryForObject(
            "select count(*) from file_requests where owner_id=? and revoked_at is null and"
                + " expires_at>now()",
            Long.class,
            owner)
        >= 100) throw new Problem(409, "Close an existing request first.");
    String token = Tokens.generate();
    db.update(
        """
        insert into file_requests(id,owner_id,folder_id,title,description,expires_at,max_bytes,allowed,maximum,password_hash,token_hash)
        values (?,?,?,?,?,?,?,?,?,?,?)
        """,
        UUID.randomUUID(),
        owner,
        options.folderId(),
        options.title().strip(),
        options.description().strip(),
        Timestamp.from(options.expires()),
        options.maxBytes(),
        String.join(",", new TreeSet<>(options.allowed())),
        options.maximum(),
        passwords.hash(options.password()),
        Tokens.hash(token));
    activity.record(
        owner, Activity.Category.Requests, "File request created", options.title().strip());
    return settings.origin() + "/r/" + token;
  }

  private Grant active(String token, boolean lock) {
    Grant grant =
        select("where r.token_hash=?" + (lock ? " for update of r" : ""), Tokens.hash(token))
            .stream()
            .findFirst()
            .orElseThrow(() -> new Problem(404, "Invalid file request."));
    if (!grant.view.status.equals("Active"))
      throw new Problem(410, "This file request is no longer accepting uploads.");
    return grant;
  }

  public PublicInfo info(String token) {
    return active(token, false).view.info;
  }

  public List<Submission> history(UUID owner, UUID requestId) {
    if (select("where r.owner_id=? and r.id=?", owner, requestId).isEmpty())
      throw Problem.missing();
    return db.query(
        """
        select s.id,s.filename,s.bytes,s.created_at from submissions s join file_requests r on r.id=s.request_id
        where r.owner_id=? and r.id=? order by s.created_at desc
        """,
        (rs, n) ->
            new Submission(
                rs.getObject(1, UUID.class),
                rs.getString(2),
                rs.getLong(3),
                rs.getTimestamp(4).toInstant()),
        owner,
        requestId);
  }

  public void change(UUID owner, UUID id, Boolean enabled) {
    accounts.lock(owner).orElseThrow(Problem::unauthorized);
    int changed =
        enabled == null
            ? db.update(
                "update file_requests set revoked_at=now(),active=false where id=? and owner_id=?"
                    + " and revoked_at is null",
                id,
                owner)
            : db.update(
                "update file_requests set active=? where id=? and owner_id=? and revoked_at is null"
                    + " and expires_at>now() and submissions<maximum",
                enabled,
                id,
                owner);
    if (changed != 1) throw Problem.missing();
    activity.record(
        owner,
        Activity.Category.Requests,
        enabled == null ? "Request revoked" : enabled ? "Request activated" : "Request paused",
        select("where r.id=? and r.owner_id=?", id, owner).get(0).view.info.title);
  }

  public void submit(String token, String password, MultipartFile file) {
    Grant candidate = active(token, false);
    passwords.check(password, candidate.passwordHash);
    var info = candidate.view.info;
    String filename =
        IncomingFiles.validate(file, info.allowed, Math.min(info.maxBytes, settings.upload()));
    accounts.lockCapacity();
    accounts.lock(candidate.owner).orElseThrow(Problem::missing);
    var grant = active(token, true);
    int admitted =
        db.update(
            """
            update file_requests set submissions=submissions+1 where id=? and submissions<maximum
              and active and revoked_at is null and expires_at>clock_timestamp()
            """,
            grant.view.id);
    if (admitted != 1) throw new Problem(410, "This request has closed.");
    var entry = drive.receive(grant.owner, grant.view.folderId, file);
    db.update(
        "insert into submissions(id,request_id,item_id,filename,bytes) values(?,?,?,?,?)",
        UUID.randomUUID(),
        grant.view.id,
        entry.id(),
        filename,
        file.getSize());
    activity.record(grant.owner, Activity.Category.Requests, "Submission received", entry.name());
  }
}
