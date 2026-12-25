package com.cloudvault.repository;

import com.cloudvault.entity.Session;
import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;

public interface Sessions extends JpaRepository<Session, UUID> {
  Optional<Session> findByTokenHash(String hash);

  boolean existsByIdAndOwnerIdAndExpiresAtAfter(UUID id, UUID owner, Instant now);

  @Modifying
  @Query("delete Session where ownerId = ?1")
  void invalidate(UUID owner);

  @Modifying
  @Query("delete Session where expiresAt <= ?1")
  void cleanup(Instant now);
}
