package com.cloudvault.service;

import com.cloudvault.exception.Problem;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.web.multipart.MultipartFile;

final class IncomingFiles {
  static final Set<String> TYPES = Set.of("txt", "pdf", "jpg", "png");

  static String validate(MultipartFile file, Set<String> allowed, long limit) {
    if (file.getSize() > limit) throw new Problem(413, "File exceeds the request size limit.");
    if (file.isEmpty()) throw Problem.invalid("Choose a non-empty file.");
    String name = Names.safe(file.getOriginalFilename());
    int dot = name.lastIndexOf('.');
    String type = dot <= 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    if (type.equals("jpeg")) type = "jpg";
    if (!allowed.contains(type)) throw Problem.invalid("This file type is not accepted.");
    try (InputStream in = file.getInputStream()) {
      boolean valid =
          switch (type) {
            case "pdf" ->
                Arrays.equals(in.readNBytes(5), "%PDF-".getBytes(StandardCharsets.US_ASCII));
            case "png" ->
                Arrays.equals(in.readNBytes(8), HexFormat.of().parseHex("89504e470d0a1a0a"));
            case "jpg" -> Arrays.equals(in.readNBytes(3), HexFormat.of().parseHex("ffd8ff"));
            case "txt" -> plainText(in);
            default -> false;
          };
      if (valid) return name;
    } catch (IOException ignored) {
    }
    throw Problem.invalid("The file contents do not match an allowed format.");
  }

  private static boolean plainText(InputStream stream) throws IOException {
    var reader = new InputStreamReader(stream, StandardCharsets.UTF_8.newDecoder());
    char[] buffer = new char[8192];
    for (int length; (length = reader.read(buffer)) != -1; ) {
      for (int n = 0; n < length; n++)
        if (Character.isISOControl(buffer[n]) && "\t\n\r".indexOf(buffer[n]) < 0) return false;
    }
    return true;
  }
}
