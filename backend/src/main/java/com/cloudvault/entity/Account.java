package com.cloudvault.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "accounts")
public class Account {
  @Id public UUID id;
  public String fullName, email, passwordHash;
  public long quota;
  public Instant createdAt, updatedAt;
}
