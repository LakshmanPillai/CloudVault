package com.cloudvault.controller;

import com.cloudvault.service.PrivateVault;
import com.cloudvault.service.PrivateVault.*;
import java.util.UUID;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/vault")
public class VaultController {
  private final PrivateVault vault;

  public VaultController(PrivateVault vault) {
    this.vault = vault;
  }

  @GetMapping
  public State state(@AuthenticationPrincipal UUID owner) {
    return vault.state(owner);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void create(@AuthenticationPrincipal UUID owner, @RequestBody Setup setup) {
    vault.create(owner, setup);
  }

  @PostMapping(value = "/files", consumes = "multipart/form-data")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void put(
      @AuthenticationPrincipal UUID owner,
      @RequestParam UUID id,
      @RequestParam String sealedName,
      @RequestPart MultipartFile file) {
    vault.put(owner, id, sealedName, file);
  }

  @GetMapping("/files/{id}")
  public ResponseEntity<InputStreamResource> read(
      @AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .header("Content-Disposition", "attachment")
        .body(new InputStreamResource(vault.download(owner, id)));
  }

  @DeleteMapping("/files/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void delete(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    vault.delete(owner, id);
  }
}
