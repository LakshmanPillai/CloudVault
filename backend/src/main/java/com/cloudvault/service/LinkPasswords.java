package com.cloudvault.service;

import com.cloudvault.exception.Problem;
import java.nio.charset.StandardCharsets;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class LinkPasswords {
  private final BCryptPasswordEncoder bcrypt;

  public LinkPasswords(BCryptPasswordEncoder bcrypt) {
    this.bcrypt = bcrypt;
  }

  public String hash(String input) {
    if (input == null || input.isEmpty()) return null;
    if (input.isBlank() || input.length() < 8 || input.getBytes(StandardCharsets.UTF_8).length > 72)
      throw Problem.invalid("Use a password of at least 8 characters and at most 72 bytes.");
    return bcrypt.encode(input);
  }

  public void check(String input, String hash) {
    if (hash != null
        && (input == null
            || input.getBytes(StandardCharsets.UTF_8).length > 72
            || !bcrypt.matches(input, hash)))
      throw new Problem(403, "A valid link password is required.");
  }
}
