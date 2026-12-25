package com.cloudvault.service;

import com.cloudvault.exception.Problem;
import com.cloudvault.storage.ObjectStorage;
import java.io.*;
import java.security.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

// Call under capacity and owner locks. A hash never crosses the account boundary.
@Component
public class ObjectsIndex {
  private final JdbcTemplate db;
  private final ObjectStorage storage;

  public ObjectsIndex(JdbcTemplate db, ObjectStorage storage) {
    this.db = db;
    this.storage = storage;
  }

  public static class Duplicate extends Problem {
    public final String filename, location;

    Duplicate(String name, String location) {
      super(409, "Identical file found.");
      this.filename = name;
      this.location = location;
    }
  }

  private String hash(InputStream source) {
    try (InputStream in = source) {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      try (var stream = new DigestInputStream(in, digest)) {
        stream.transferTo(OutputStream.nullOutputStream());
      }
      return HexFormat.of().formatHex(digest.digest());
    } catch (IOException | NoSuchAlgorithmException ex) {
      throw new Problem(503, "Could not verify the file contents.");
    }
  }

  public String digest(MultipartFile file) {
    try {
      return hash(file.getInputStream());
    } catch (IOException e) {
      throw Problem.invalid("Cannot read file.");
    }
  }

  public record Match(String key, String name, String location) {}

  public Optional<Match> find(UUID owner, long size, String digest) {
    // Hash only same-size legacy candidates. Leave their object keys intact.
    for (String key :
        db.queryForList(
            "select object_key from stored_objects where owner_id=? and bytes=? and sha256 is null",
            String.class,
            owner,
            size)) {
      db.update(
          "update stored_objects set sha256=? where object_key=?",
          hash(storage.downloadObject(key)),
          key);
    }
    return db
        .query(
            """
            with recursive candidate as (
              select i.object_key,i.name,i.parent_id,i.deleted_at from stored_objects s join items i using(object_key,owner_id)
              where s.owner_id=? and s.bytes=? and s.sha256=? order by i.deleted_at nulls first,i.created_at limit 1
            ), ancestors(id,name,parent_id,level) as (
              select i.id,i.name,i.parent_id,1 from candidate c join items i on i.id=c.parent_id
              union all
              select i.id,i.name,i.parent_id,a.level+1 from ancestors a join items i on i.id=a.parent_id
            )
            select object_key,name,case when deleted_at is null then 'My Files' else 'Trash' end ||
              coalesce((select ' / '||string_agg(name,' / ' order by level desc) from ancestors),'') from candidate
            """,
            (rs, n) -> new Match(rs.getString(1), rs.getString(2), rs.getString(3)),
            owner,
            size,
            digest)
        .stream()
        .findFirst();
  }

  public void add(UUID owner, String key, long bytes, String digest) {
    db.update(
        "insert into stored_objects(owner_id,object_key,bytes,sha256) values(?,?,?,?)",
        owner,
        key,
        bytes,
        digest);
  }

  public String available(UUID owner, UUID parent, String name) {
    Set<String> names =
        new HashSet<>(
            db.queryForList(
                "select lower(name) from items where owner_id=? and parent_id is not distinct from"
                    + " ? and deleted_at is null",
                String.class,
                owner,
                parent));
    int suffix = name.lastIndexOf('.');
    String ext = suffix > 0 && name.length() - suffix <= 20 ? name.substring(suffix) : "";
    String stem = name.substring(0, name.length() - ext.length());
    String candidate = name;
    for (int n = 2; names.contains(candidate.toLowerCase(Locale.ROOT)); n++) {
      String tail = " (" + n + ")" + ext;
      candidate = stem.substring(0, Math.min(stem.length(), 200 - tail.length())) + tail;
    }
    return candidate;
  }
}
