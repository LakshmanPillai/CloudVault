package com.cloudvault.config;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("vault")
public record Settings(
    boolean local,
    boolean secure,
    @NotBlank String origin,
    @Size(min = 32) String secret,
    @Min(60) @Max(1800) int lifetime,
    @Positive @Max(104857600) long upload,
    @Positive long quota,
    @Positive long capacity,
    @Min(0) int users,
    @Positive int items,
    @Pattern(regexp = "minio|r2|s3") String provider,
    String endpoint,
    String publicEndpoint,
    @NotBlank String region,
    @NotBlank String bucket,
    String access,
    String key,
    boolean pathStyle,
    @Min(10) @Max(300) int presign) {
  @Override
  public String toString() {
    return "Settings[redacted]";
  }
}
