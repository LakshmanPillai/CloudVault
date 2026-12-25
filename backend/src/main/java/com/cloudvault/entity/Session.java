package com.cloudvault.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "sessions")
public class Session {
  @Id public UUID id;
  public UUID ownerId;
  public String tokenHash;
  public Instant expiresAt;
}
