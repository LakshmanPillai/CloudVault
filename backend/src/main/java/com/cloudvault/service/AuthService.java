package com.cloudvault.service;

import com.cloudvault.config.Settings;
import com.cloudvault.dto.Models.*;
import com.cloudvault.entity.*;
import com.cloudvault.exception.Problem;
import com.cloudvault.repository.*;
import com.cloudvault.security.Tokens;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class AuthService {
  private final Accounts accounts;
  private final Sessions sessions;
  private final Items items;
  private final Settings settings;
  private final BCryptPasswordEncoder bcrypt;
  private final JwtEncoder encoder;
  private final String dummy;
  private final Activity activity;

  public AuthService(
      Accounts accounts,
      Sessions sessions,
      Items items,
      Settings settings,
      BCryptPasswordEncoder bcrypt,
      JwtEncoder encoder,
      Activity activity) {
    this.activity = activity;
    this.accounts = accounts;
    this.sessions = sessions;
    this.items = items;
    this.settings = settings;
    this.bcrypt = bcrypt;
    this.encoder = encoder;
    dummy = bcrypt.encode(Tokens.generate());
  }

  public record Grant(Me me, String access, String refresh) {}

  private String email(String value) {
    return value.strip().toLowerCase(Locale.ROOT);
  }

  private String password(String value) {
    if (value.getBytes(StandardCharsets.UTF_8).length > 72 || value.isBlank())
      throw Problem.invalid("Use a password of 10 to 72 bytes.");
    return value;
  }

  public Grant register(Register input) {
    var account = new Account();
    account.id = UUID.randomUUID();
    account.email = email(input.email());
    account.fullName = input.name().strip();
    account.passwordHash = bcrypt.encode(password(input.password()));
    account.quota = settings.quota();
    account.createdAt = account.updatedAt = Instant.now();
    accounts.lockCapacity();
    if (accounts.count() >= settings.users()) throw new Problem(403, "Registration is closed.");
    if (accounts.findByEmail(account.email).isPresent())
      throw new Problem(409, "This email is already registered.");
    accounts.saveAndFlush(account);
    activity.record(account.id, Activity.Category.Security, "Account created", "");
    return issue(account, null);
  }

  // The failure path changes only the audit trail. Keep the same owner lock and transaction.
  @Transactional(noRollbackFor = BadCredentials.class)
  public Grant login(Login input) {
    var candidate = accounts.lockEmail(email(input.email()));
    if (input.password().getBytes(StandardCharsets.UTF_8).length > 72
        || !bcrypt.matches(input.password(), candidate.map(a -> a.passwordHash).orElse(dummy))
        || candidate.isEmpty()) {
      candidate.ifPresent(
          a ->
              activity.record(
                  a.id, Activity.Category.Security, "Failed sign-in", "Incorrect credentials"));
      throw new BadCredentials();
    }
    Account account = candidate.get();
    activity.record(account.id, Activity.Category.Security, "Signed in", "");
    return issue(account, null);
  }

  private static class BadCredentials extends Problem {
    BadCredentials() {
      super(401, "Email or password is incorrect.");
    }
  }

  private Grant issue(Account a, Session previous) {
    var now = Instant.now();
    String token = null;
    Session session = previous;
    if (session == null) {
      token = Tokens.generate();
      session = new Session();
      session.id = UUID.randomUUID();
      session.ownerId = a.id;
      session.expiresAt = now.plus(Duration.ofDays(7));
      session.tokenHash = Tokens.hash(token);
      sessions.save(session);
    }
    var claims =
        JwtClaimsSet.builder()
            .issuer("cloudvault")
            .subject(a.id.toString())
            .id(session.id.toString())
            .issuedAt(now)
            .expiresAt(now.plusSeconds(settings.lifetime()))
            .build();
    String access =
        encoder
            .encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
            .getTokenValue();
    return new Grant(
        new Me(a, items.used(a.id), settings.upload(), items.saved(a.id)), access, token);
  }

  public Grant refresh(String token) {
    Session session =
        sessions
            .findByTokenHash(Tokens.hash(token))
            .filter(s -> s.expiresAt.isAfter(Instant.now()))
            .orElseThrow(Problem::unauthorized);
    return issue(accounts.findById(session.ownerId).orElseThrow(Problem::unauthorized), session);
  }

  public void logout(String token) {
    sessions.findByTokenHash(Tokens.hash(token)).ifPresent(sessions::delete);
  }

  public Me me(UUID owner) {
    return new Me(
        accounts.findById(owner).orElseThrow(Problem::unauthorized),
        items.used(owner),
        settings.upload(),
        items.saved(owner));
  }

  public Me profile(UUID owner, Profile input) {
    var a = accounts.lock(owner).orElseThrow(Problem::unauthorized);
    a.fullName = input.name().strip();
    a.updatedAt = Instant.now();
    return me(owner);
  }

  public Grant change(UUID owner, Password input) {
    var a = accounts.lock(owner).orElseThrow(Problem::unauthorized);
    if (!bcrypt.matches(password(input.current()), a.passwordHash))
      throw Problem.invalid("Current password is incorrect.");
    a.passwordHash = bcrypt.encode(password(input.password()));
    a.updatedAt = Instant.now();
    sessions.invalidate(owner);
    activity.record(
        owner, Activity.Category.Security, "Password changed", "Previous sessions ended");
    return issue(a, null);
  }

  @Scheduled(fixedDelay = 3600000)
  public void clean() {
    sessions.cleanup(Instant.now());
  }
}
