package com.cloudvault.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "links")
public class Link {
  @Id public UUID id;
  public UUID ownerId, fileId;
  public String tokenHash, passwordHash;
  public Integer downloadLimit;

  @Column(updatable = false)
  public long downloads;

  public Long remaining() {
    return downloadLimit == null ? null : downloadLimit - downloads;
  }

  public String status() {
    if (revokedAt != null) return "Revoked";
    if (!expiresAt.isAfter(Instant.now())) return "Expired";
    return downloadLimit != null && downloads >= downloadLimit ? "Exhausted" : "Active";
  }

  public Instant expiresAt, createdAt, revokedAt;
}
