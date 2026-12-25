package com.cloudvault.service;

import com.cloudvault.repository.Links;
import com.cloudvault.storage.ObjectStorage;
import java.time.*;
import org.slf4j.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class Cleanup {
  private static final Logger log = LoggerFactory.getLogger(Cleanup.class);
  private final JdbcTemplate db;
  private final ObjectStorage storage;
  private final Links links;

  public Cleanup(JdbcTemplate db, ObjectStorage storage, Links links) {
    this.db = db;
    this.storage = storage;
    this.links = links;
  }

  public void enqueue(String key, long size) {
    db.update("insert into pending_deletes values (?,?)", key, size);
  }

  @Scheduled(fixedDelayString = "${cleanup.delay-ms:5000}")
  public void drain() {
    for (String key :
        db.queryForList("select object_key from pending_deletes limit 50", String.class)) {
      try {
        storage.deleteObject(key);
        db.update("delete from pending_deletes where object_key=?", key);
      } catch (RuntimeException ex) {
        log.warn("Object cleanup deferred ({})", ex.getClass().getSimpleName());
      }
    }
  }

  @Scheduled(fixedDelay = 3600000)
  @Transactional
  public void expire() {
    links.cleanup(Instant.now().minus(Duration.ofDays(30)));
  }
}
