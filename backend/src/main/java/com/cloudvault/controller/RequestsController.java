package com.cloudvault.controller;

import com.cloudvault.service.Requests;
import com.cloudvault.service.Requests.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api")
public class RequestsController {
  private final Requests service;

  public RequestsController(Requests service) {
    this.service = service;
  }

  public record Switch(@NotNull Boolean active) {}

  @PostMapping("/requests")
  @ResponseStatus(HttpStatus.CREATED)
  public Map<String, String> create(
      @AuthenticationPrincipal UUID owner, @RequestBody @Valid Create options) {
    return Map.of("url", service.create(owner, options));
  }

  @GetMapping("/requests")
  public List<View> list(@AuthenticationPrincipal UUID owner) {
    return service.list(owner);
  }

  @GetMapping("/requests/{id}/submissions")
  public List<Submission> history(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    return service.history(owner, id);
  }

  @PatchMapping("/requests/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void change(
      @AuthenticationPrincipal UUID owner,
      @PathVariable UUID id,
      @RequestBody @Valid Switch state) {
    service.change(owner, id, state.active());
  }

  @DeleteMapping("/requests/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void revoke(@AuthenticationPrincipal UUID owner, @PathVariable UUID id) {
    service.change(owner, id, null);
  }

  @GetMapping("/public/requests/{token}")
  public PublicInfo info(@PathVariable String token) {
    return service.info(token);
  }

  @PostMapping(value = "/public/requests/{token}", consumes = "multipart/form-data")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void submit(
      @PathVariable String token,
      @RequestPart MultipartFile file,
      @RequestPart(required = false) String password) {
    service.submit(token, password, file);
  }
}
