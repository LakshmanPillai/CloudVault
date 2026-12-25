package com.cloudvault.controller;

import com.cloudvault.dto.Models.*;
import com.cloudvault.exception.Problem;
import com.cloudvault.service.Drive;
import com.cloudvault.storage.ObjectStorage;
import jakarta.validation.Valid;
import java.util.*;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api")
public class DriveController {
  private final Drive drive;
  private final ObjectStorage storage;

  public DriveController(Drive drive, ObjectStorage storage) {
    this.drive = drive;
    this.storage = storage;
  }

  @GetMapping("/items")
  public List<Entry> list(@AuthenticationPrincipal UUID owner) {
    return drive.list(owner);
  }

  @PostMapping("/folders")
  @ResponseStatus(HttpStatus.CREATED)
  public Entry folder(@AuthenticationPrincipal UUID owner, @RequestBody @Valid Folder input) {
    return drive.folder(owner, input);
  }

  @PostMapping(value = "/files/upload", consumes = "multipart/form-data")
  @ResponseStatus(HttpStatus.CREATED)
  public Entry upload(
      @AuthenticationPrincipal UUID owner,
      @RequestParam(required = false) UUID parentId,
      @RequestParam(defaultValue = "false") boolean keepCopy,
      @RequestPart MultipartFile file) {
    return drive.upload(owner, parentId, file, keepCopy);
  }

  @PatchMapping("/items/{id}")
  public Entry edit(
      @AuthenticationPrincipal UUID owner, @PathVariable UUID id, @RequestBody Edit change) {
    return drive.edit(owner, id, change);
  }

  @PostMapping("/items/{id}/visit")
  public Entry visit(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    return drive.visit(owner, id);
  }

  @DeleteMapping("/items/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void trash(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    drive.trash(owner, id);
  }

  @PostMapping("/items/{id}/restore")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void restore(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    drive.restore(owner, id);
  }

  @DeleteMapping("/items/{id}/permanent")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void purge(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    drive.purge(owner, id);
  }

  @DeleteMapping("/trash")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void empty(@AuthenticationPrincipal UUID owner) {
    drive.purge(owner, null);
  }

  @PostMapping("/files/{id}/shares")
  @ResponseStatus(HttpStatus.CREATED)
  public Map<String, String> share(
      @AuthenticationPrincipal UUID owner,
      @PathVariable UUID id,
      @RequestBody DurationChoice input) {
    return Map.of("url", drive.share(owner, id, input));
  }

  @GetMapping("/shares")
  public List<Shared> shares(@AuthenticationPrincipal UUID owner) {
    return drive.shares(owner);
  }

  @DeleteMapping("/shares/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void revoke(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    drive.revoke(owner, id);
  }

  @GetMapping("/public/shares/{token}")
  public PublicFile info(@PathVariable String token) {
    return drive.info(token);
  }

  @GetMapping("/files/{id}/download")
  public Map<String, String> download(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    return Map.of("url", drive.download(owner, id));
  }

  @GetMapping("/public/shares/{token}/download")
  public Map<String, String> publicDownload(@PathVariable String token) {
    return Map.of("url", drive.legacyDownload(token));
  }

  @GetMapping("/public/shares/{token}/content")
  public ResponseEntity<InputStreamResource> legacyContent(@PathVariable String token) {
    return attachment(drive.deliver(token, null, true));
  }

  @PostMapping("/public/shares/{token}/download")
  public ResponseEntity<InputStreamResource> deliver(
      @PathVariable String token, @RequestBody Access access) {
    return attachment(drive.deliver(token, access.password(), false));
  }

  private ResponseEntity<InputStreamResource> attachment(Drive.Content file) {
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .cacheControl(CacheControl.noStore())
        .header(
            "Content-Disposition",
            ContentDisposition.attachment()
                .filename(file.name(), java.nio.charset.StandardCharsets.UTF_8)
                .build()
                .toString())
        .header(
            "X-CloudVault-Name",
            java.net.URLEncoder.encode(file.name(), java.nio.charset.StandardCharsets.UTF_8)
                .replace("+", "%20"))
        .contentLength(file.bytes())
        .body(new InputStreamResource(storage.downloadObject(file.key())));
  }

  @GetMapping("/files/{id}/preview")
  public ResponseEntity<InputStreamResource> preview(
      @AuthenticationPrincipal UUID owner,
      @PathVariable UUID id,
      @RequestParam(defaultValue = "false") boolean thumbnail) {
    return stream(drive.content(owner, id, null, !thumbnail));
  }

  @GetMapping("/public/shares/{token}/preview")
  public ResponseEntity<InputStreamResource> publicPreview(@PathVariable String token) {
    return stream(drive.content(null, null, token, false));
  }

  private ResponseEntity<InputStreamResource> stream(Drive.Content file) {
    if (file.mime().equals("application/octet-stream"))
      throw new Problem(415, "Preview unavailable.");
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .header("Content-Disposition", "attachment")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .contentLength(file.bytes())
        .body(new InputStreamResource(storage.downloadObject(file.key())));
  }
}
