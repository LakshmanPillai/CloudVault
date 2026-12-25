package com.cloudvault.service;

import com.cloudvault.config.Settings;
import com.cloudvault.exception.Problem;
import com.cloudvault.repository.*;
import com.cloudvault.storage.ObjectStorage;
import java.io.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;

@Service
@Transactional
public class PrivateVault {
  private final Accounts accounts;
  private final Items items;
  private final JdbcTemplate db;
  private final ObjectStorage storage;
  private final Settings settings;
  private final Cleanup cleanup;
  private final Activity activity;

  public PrivateVault(
      Accounts accounts,
      Items items,
      JdbcTemplate db,
      ObjectStorage storage,
      Settings settings,
      Cleanup cleanup,
      Activity activity) {
    this.activity = activity;
    this.accounts = accounts;
    this.items = items;
    this.db = db;
    this.storage = storage;
    this.settings = settings;
    this.cleanup = cleanup;
  }

  public record Setup(String salt, String verifier) {}

  public record Sealed(UUID id, String sealedName, long bytes, Instant created) {}

  public record State(Setup setup, List<Sealed> files) {}

  public State state(UUID owner) {
    Setup setup =
        db
            .query(
                "select salt,verifier from private_vaults where owner_id=?",
                (rs, n) -> new Setup(rs.getString(1), rs.getString(2)),
                owner)
            .stream()
            .findFirst()
            .orElse(null);
    List<Sealed> files =
        db.query(
            "select id,sealed_name,bytes,created_at from sealed_files where owner_id=? order by"
                + " created_at desc",
            (rs, n) ->
                new Sealed(
                    rs.getObject(1, UUID.class),
                    rs.getString(2),
                    rs.getLong(3),
                    rs.getTimestamp(4).toInstant()),
            owner);
    return new State(setup, files);
  }

  private static byte[] decode(String value, int min, int max) {
    if (value != null && value.length() <= max) {
      try {
        byte[] decoded = Base64.getDecoder().decode(value);
        if (decoded.length >= min) return decoded;
      } catch (IllegalArgumentException ignored) {
      }
    }
    throw Problem.invalid("Invalid sealed metadata.");
  }

  private void reserve(UUID owner, byte[] envelope) {
    db.update("insert into vault_nonces values (?,?)", owner, Arrays.copyOf(envelope, 12));
  }

  public void create(UUID owner, Setup setup) {
    accounts.lock(owner).orElseThrow(Problem::unauthorized);
    if (decode(setup.salt(), 32, 44).length != 32) throw Problem.invalid("Invalid vault salt.");
    db.update(
        "insert into private_vaults(owner_id,salt,verifier) values (?,?,?)",
        owner,
        setup.salt(),
        setup.verifier());
    reserve(owner, decode(setup.verifier(), 29, 128));
    activity.record(owner, Activity.Category.Vault, "Private Vault created", "");
  }

  public void put(UUID owner, UUID id, String name, MultipartFile file) {
    long size = file.getSize();
    if (size < 28 || !"sealed.bin".equals(file.getOriginalFilename()))
      throw Problem.invalid("Expected an encrypted file.");
    accounts.lockCapacity();
    var account = accounts.lock(owner).orElseThrow(Problem::unauthorized);
    if (size > settings.upload()
        || size > account.quota - items.used(owner)
        || size > settings.capacity() - items.total())
      throw new Problem(413, "Insufficient space for the encrypted file.");
    if (db.queryForObject("select count(*) from sealed_files where owner_id=?", Long.class, owner)
        >= settings.items()) throw new Problem(409, "Vault item limit reached.");
    reserve(owner, decode(name, 29, 1600));
    String key = "objects/vault/" + UUID.randomUUID();
    try (InputStream in = new BufferedInputStream(file.getInputStream())) {
      in.mark(12);
      reserve(owner, in.readNBytes(12));
      in.reset();
      db.update(
          "insert into sealed_files(id,owner_id,sealed_name,bytes,object_key) values(?,?,?,?,?)",
          id,
          owner,
          name,
          size,
          key);
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            public void afterCompletion(int status) {
              if (status == STATUS_ROLLED_BACK) storage.deleteObject(key);
            }
          });
      storage.uploadObject(key, in, size);
      activity.record(owner, Activity.Category.Vault, "Encrypted file uploaded", "");
    } catch (IOException e) {
      throw Problem.invalid("Unable to read encrypted file.");
    }
  }

  public record ObjectRef(String key, long bytes) {}

  private ObjectRef get(UUID owner, UUID id) {
    return db
        .query(
            "select object_key,bytes from sealed_files where owner_id=? and id=?",
            (rs, n) -> new ObjectRef(rs.getString(1), rs.getLong(2)),
            owner,
            id)
        .stream()
        .findFirst()
        .orElseThrow(Problem::missing);
  }

  public InputStream download(UUID owner, UUID id) {
    var file = get(owner, id);
    if (storage.getObjectSize(file.key()) != file.bytes())
      throw new Problem(409, "Encrypted file is incomplete.");
    activity.record(owner, Activity.Category.Vault, "Encrypted download authorized", "");
    return storage.downloadObject(file.key());
  }

  public void delete(UUID owner, UUID id) {
    accounts.lock(owner).orElseThrow(Problem::unauthorized);
    var file = get(owner, id);
    db.update("delete from sealed_files where owner_id=? and id=?", owner, id);
    cleanup.enqueue(file.key(), file.bytes());
    activity.record(owner, Activity.Category.Vault, "Encrypted file deleted", "");
  }
}
