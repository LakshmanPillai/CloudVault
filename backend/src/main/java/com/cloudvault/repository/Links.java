package com.cloudvault.repository;

import com.cloudvault.entity.Link;
import java.util.*;
import org.springframework.data.jpa.repository.*;

public interface Links extends JpaRepository<Link, UUID> {
  Optional<Link> findByTokenHash(String hash);

  List<Link> findByOwnerIdOrderByCreatedAtDesc(UUID owner);

  Optional<Link> findByIdAndOwnerId(UUID id, UUID owner);

  // Recheck the budget and grant on the write, including after any lock wait.
  @Modifying
  @Query(
      value =
          """
          update links set downloads=downloads+1
          where id=?1 and revoked_at is null and expires_at>clock_timestamp()
          and (download_limit is null or downloads<download_limit)
          and exists(select 1 from items where id=links.file_id and owner_id=links.owner_id and deleted_at is null)
          """,
      nativeQuery = true)
  int reserve(UUID id);

  @Modifying
  @Query("delete Link where expiresAt < ?1")
  void cleanup(java.time.Instant cutoff);
}
