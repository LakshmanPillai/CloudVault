package com.cloudvault.storage;

import com.cloudvault.config.Settings;
import com.cloudvault.exception.Problem;
import jakarta.annotation.PreDestroy;
import java.io.InputStream;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.*;
import software.amazon.awssdk.core.client.config.ClientOverrideConfiguration;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.*;
import software.amazon.awssdk.services.s3.model.*;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Component
public class S3Storage implements ObjectStorage {
  private final Settings s;
  private final S3Client client;
  private final S3Presigner signer;

  public S3Storage(Settings s) {
    this.s = s;
    var region = Region.of(s.region());
    var credentials =
        s.access().isBlank()
            ? DefaultCredentialsProvider.builder().build()
            : StaticCredentialsProvider.create(AwsBasicCredentials.create(s.access(), s.key()));
    var config =
        S3Configuration.builder()
            .pathStyleAccessEnabled(s.pathStyle())
            .chunkedEncodingEnabled(!s.provider().equals("r2"))
            .build();
    var api =
        S3Client.builder()
            .region(region)
            .credentialsProvider(credentials)
            .serviceConfiguration(config)
            .overrideConfiguration(
                ClientOverrideConfiguration.builder()
                    .apiCallTimeout(Duration.ofSeconds(90))
                    .build());
    var signing =
        S3Presigner.builder()
            .region(region)
            .credentialsProvider(credentials)
            .serviceConfiguration(config);
    if (!s.endpoint().isBlank()) api.endpointOverride(URI.create(s.endpoint()));
    if (!s.publicEndpoint().isBlank()) signing.endpointOverride(URI.create(s.publicEndpoint()));
    client = api.build();
    signer = signing.build();
    if (s.local() && s.provider().equals("minio")) {
      try {
        client.headBucket(b -> b.bucket(s.bucket()));
      } catch (S3Exception e) {
        if (e.statusCode() != 404) throw e;
        client.createBucket(b -> b.bucket(s.bucket()));
      }
    }
  }

  @PreDestroy
  void close() {
    client.close();
    signer.close();
  }

  public void uploadObject(String key, InputStream content, long bytes) {
    client.putObject(
        b ->
            b.bucket(s.bucket())
                .key(key)
                .contentType("application/octet-stream")
                .contentDisposition("attachment"),
        RequestBody.fromInputStream(content, bytes));
  }

  public InputStream downloadObject(String key) {
    return client.getObject(b -> b.bucket(s.bucket()).key(key));
  }

  public void deleteObject(String key) {
    client.deleteObject(b -> b.bucket(s.bucket()).key(key));
  }

  public long getObjectSize(String key) {
    try {
      return client.headObject(b -> b.bucket(s.bucket()).key(key)).contentLength();
    } catch (S3Exception e) {
      if (e.statusCode() == 404) throw new Problem(404, "File content is missing.");
      throw e;
    }
  }

  public boolean objectExists(String key) {
    try {
      getObjectSize(key);
      return true;
    } catch (Problem p) {
      return false;
    }
  }

  public URL generatePresignedDownloadUrl(String key, String name) {
    String encoded =
        URLEncoder.encode(name, StandardCharsets.UTF_8).replace("+", "%20").replace("*", "%2A");
    String fallback = name.replaceAll("[^a-zA-Z0-9._ -]", "_");
    String disposition = "attachment; filename=\"" + fallback + "\"; filename*=UTF-8''" + encoded;
    return signer
        .presignGetObject(
            b ->
                b.signatureDuration(Duration.ofSeconds(s.presign()))
                    .getObjectRequest(
                        req ->
                            req.bucket(s.bucket())
                                .key(key)
                                .responseContentType("application/octet-stream")
                                .responseContentDisposition(disposition)))
        .url();
  }
}
