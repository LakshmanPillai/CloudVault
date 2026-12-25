package com.cloudvault.controller;

import com.cloudvault.config.Settings;
import com.cloudvault.dto.Models.*;
import com.cloudvault.service.AuthService;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class AuthController {
  private final AuthService auth;
  private final Settings settings;

  public AuthController(AuthService auth, Settings settings) {
    this.auth = auth;
    this.settings = settings;
  }

  private void cookie(
      HttpServletResponse res, String name, String value, int seconds, String path) {
    res.addHeader(
        HttpHeaders.SET_COOKIE,
        ResponseCookie.from(name, value)
            .path(path)
            .secure(settings.secure())
            .sameSite("Strict")
            .httpOnly(true)
            .maxAge(seconds)
            .build()
            .toString());
  }

  private Me grant(HttpServletResponse res, AuthService.Grant grant) {
    cookie(res, "cv_access", grant.access(), settings.lifetime(), "/api");
    if (grant.refresh() != null) cookie(res, "cv_refresh", grant.refresh(), 604800, "/api/auth");
    return grant.me();
  }

  @GetMapping("/health")
  public java.util.Map<String, String> health() {
    return java.util.Map.of("status", "up");
  }

  @PostMapping("/auth/register")
  @ResponseStatus(HttpStatus.CREATED)
  public Me register(@RequestBody @Valid Register input, HttpServletResponse res) {
    return grant(res, auth.register(input));
  }

  @PostMapping("/auth/login")
  public Me login(@RequestBody @Valid Login input, HttpServletResponse res) {
    return grant(res, auth.login(input));
  }

  @PostMapping("/auth/refresh")
  public Me refresh(
      @CookieValue(value = "cv_refresh", defaultValue = "") String token, HttpServletResponse res) {
    return grant(res, auth.refresh(token));
  }

  @PostMapping("/auth/logout")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void logout(
      @CookieValue(value = "cv_refresh", defaultValue = "") String token, HttpServletResponse res) {
    auth.logout(token);
    cookie(res, "cv_access", "", 0, "/api");
    cookie(res, "cv_refresh", "", 0, "/api/auth");
  }

  @GetMapping({"/auth/me", "/storage/usage"})
  public Me me(@AuthenticationPrincipal UUID owner) {
    return auth.me(owner);
  }

  @PatchMapping("/auth/profile")
  public Me profile(@AuthenticationPrincipal UUID owner, @RequestBody @Valid Profile input) {
    return auth.profile(owner, input);
  }

  @PostMapping("/auth/password")
  public Me change(
      @AuthenticationPrincipal UUID owner,
      @RequestBody @Valid Password input,
      HttpServletResponse res) {
    return grant(res, auth.change(owner, input));
  }
}
