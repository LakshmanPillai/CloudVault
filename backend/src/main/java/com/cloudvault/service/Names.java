package com.cloudvault.service;

import com.cloudvault.exception.Problem;
import java.text.Normalizer;
import java.util.*;

public final class Names {
  public static String safe(String input) {
    if (input == null) throw Problem.invalid("Choose a name.");
    String name = Normalizer.normalize(input.strip(), Normalizer.Form.NFC);
    if (name.isEmpty()
        || name.length() > 200
        || name.endsWith(".")
        || name.matches("(?s).*[\\p{Cc}\\p{Cf}<>:\"/\\\\|?*].*")
        || name.matches("(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\..*)?$"))
      throw Problem.invalid(
          "Choose a valid name without paths or special characters (up to 200 characters).");
    return name;
  }

  // The browser never navigates to these bytes. The type only selects a restricted viewer.
  public static String type(String name) {
    String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
    return switch (ext) {
      case "jpg", "jpeg" -> "image/jpeg";
      case "png", "gif", "webp", "avif" -> "image/" + ext;
      case "pdf" -> "application/pdf";
      case "txt", "md", "csv", "log", "json", "java", "ts", "py", "xml", "css", "yaml", "yml" ->
          "text/plain";
      case "mp3" -> "audio/mpeg";
      case "wav", "ogg", "flac" -> "audio/" + ext;
      case "m4a" -> "audio/mp4";
      case "mp4", "webm" -> "video/" + ext;
      case "mov" -> "video/quicktime";
      default -> "application/octet-stream";
    };
  }
}
