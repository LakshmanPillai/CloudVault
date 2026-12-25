package com.cloudvault.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "items")
public class Item {
  @Id public UUID id;
  public UUID ownerId, parentId, trashRoot;
  public String name, originalName, objectKey, mime;
  public boolean folder, starred;
  public long bytes;
  public Instant createdAt, updatedAt, accessedAt, deletedAt;
}
