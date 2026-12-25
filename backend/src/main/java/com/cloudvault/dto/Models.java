package com.cloudvault.dto;

import com.cloudvault.entity.*;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.UUID;

public final class Models {
  public record Register(
      @NotBlank @Size(max = 80) String name,
      @NotBlank @Email @Size(max = 254) String email,
      @NotNull @Size(min = 10, max = 72) String password) {}

  public record Login(
      @NotBlank @Email @Size(max = 254) String email, @NotBlank @Size(max = 72) String password) {}

  public record Password(
      @NotBlank @Size(max = 72) String current,
      @NotNull @Size(min = 10, max = 72) String password) {}

  public record Profile(@NotBlank @Size(max = 80) String name) {}

  public record Me(
      UUID id,
      String name,
      String email,
      Instant created,
      long used,
      long quota,
      long maxUpload,
      long saved) {
    public Me(Account a, long used, long max, long saved) {
      this(a.id, a.fullName, a.email, a.createdAt, used, a.quota, max, saved);
    }
  }

  public record Folder(@NotBlank String name, UUID parentId) {}

  public record Edit(String name, Boolean starred, boolean move, UUID parentId) {}

  public record Entry(
      UUID id,
      String name,
      UUID parentId,
      boolean folder,
      boolean starred,
      long bytes,
      String mime,
      Instant created,
      Instant modified,
      Instant accessed,
      Instant deleted,
      UUID trashRoot) {
    public Entry(Item i) {
      this(
          i.id,
          i.name,
          i.parentId,
          i.folder,
          i.starred,
          i.bytes,
          i.mime,
          i.createdAt,
          i.updatedAt,
          i.accessedAt,
          i.deletedAt,
          i.trashRoot);
    }
  }

  public record DurationChoice(int hours, Integer limit, String password, Instant expires) {}

  public record Access(String password) {}

  public record Shared(
      UUID id,
      UUID fileId,
      String name,
      Instant expires,
      String status,
      Long remaining,
      long downloads,
      boolean protectedByPassword) {
    public Shared(Link l, Item i) {
      this(
          l.id,
          l.fileId,
          i.name,
          l.expiresAt,
          l.status(),
          l.remaining(),
          l.downloads,
          l.passwordHash != null);
    }
  }

  public record PublicFile(
      String name,
      long bytes,
      String mime,
      Instant expires,
      Long remaining,
      boolean protectedByPassword) {}
}
