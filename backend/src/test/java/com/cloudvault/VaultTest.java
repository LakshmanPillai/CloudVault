package com.cloudvault;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.cloudvault.dto.Models.*;
import com.cloudvault.entity.*;
import com.cloudvault.exception.Problem;
import com.cloudvault.repository.*;
import com.cloudvault.service.*;
import com.cloudvault.storage.ObjectStorage;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;

@SpringBootTest(
    properties = {
      "vault.local=true",
      "vault.secure=false",
      "vault.origin=http://localhost:5176",
      "vault.provider=minio",
      "vault.bucket=test",
      "vault.region=us-east-1",
      "vault.users=50",
      "vault.quota=10",
      "vault.capacity=10000"
    })
@AutoConfigureMockMvc
@Testcontainers
class VaultTest {
  @Container
  static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:17-alpine");

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry p) {
    p.add("spring.datasource.url", postgres::getJdbcUrl);
    p.add("spring.datasource.username", postgres::getUsername);
    p.add("spring.datasource.password", postgres::getPassword);
    String secret = com.cloudvault.security.Tokens.generate();
    p.add("vault.secret", () -> secret);
  }

  @MockitoBean ObjectStorage storage;
  @Autowired MockMvc mvc;
  @Autowired Accounts accounts;
  @Autowired Items items;
  @Autowired Links links;
  @Autowired Drive drive;
  @Autowired AuthService auth;
  @Autowired BCryptPasswordEncoder bcrypt;
  @Autowired ObjectMapper json;
  static final String PASSWORD = "only-in-automated-tests";

  String email() {
    return UUID.randomUUID() + "@example.test";
  }

  AuthService.Grant account() {
    return auth.register(new Register("Reader", email(), PASSWORD));
  }

  MockMultipartFile sample() {
    return new MockMultipartFile("file", "note.txt", "text/plain", "123456".getBytes());
  }

  @Test
  void authenticationAndCsrf() throws Exception {
    String email = email();
    String input = json.writeValueAsString(new Register("Student", email, PASSWORD));
    mvc.perform(post("/api/auth/register").contentType("application/json").content(input))
        .andExpect(status().isForbidden());
    mvc.perform(
            post("/api/auth/register")
                .header("X-CloudVault", "1")
                .header("Origin", "https://example.test")
                .contentType("application/json")
                .content(input))
        .andExpect(status().isForbidden());
    mvc.perform(
            post("/api/auth/register")
                .header("X-CloudVault", "1")
                .contentType("application/json")
                .content(input))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.passwordHash").doesNotExist());
    Account a = accounts.findByEmail(email).orElseThrow();
    assertThat(a.passwordHash).isNotEqualTo(PASSWORD);
    assertThat(bcrypt.matches(PASSWORD, a.passwordHash)).isTrue();
    mvc.perform(
            post("/api/auth/register")
                .header("X-CloudVault", "1")
                .contentType("application/json")
                .content(input))
        .andExpect(status().isConflict());
    mvc.perform(
            post("/api/auth/login")
                .header("X-CloudVault", "1")
                .contentType("application/json")
                .content(input.replace(PASSWORD, "wrong")))
        .andExpect(status().isUnauthorized());
    var response =
        mvc.perform(
                post("/api/auth/login")
                    .header("X-CloudVault", "1")
                    .contentType("application/json")
                    .content(input))
            .andExpect(status().isOk())
            .andExpect(cookie().httpOnly("cv_access", true))
            .andReturn()
            .getResponse();
    var access = response.getCookie("cv_access");
    var refresh = response.getCookie("cv_refresh");
    mvc.perform(get("/api/auth/me").cookie(access))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.email").value(email));
    mvc.perform(get("/api/items").cookie(new Cookie("cv_access", "invalid")))
        .andExpect(status().isUnauthorized());
    mvc.perform(post("/api/auth/refresh").cookie(refresh).header("X-CloudVault", "1"))
        .andExpect(status().isOk());
    mvc.perform(post("/api/auth/logout").cookie(refresh).header("X-CloudVault", "1"))
        .andExpect(status().isNoContent());
    mvc.perform(get("/api/items").cookie(access)).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/auth/refresh").cookie(refresh).header("X-CloudVault", "1"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void passwordChangeInvalidatesOtherSessions() throws Exception {
    var user = account();
    auth.change(user.me().id(), new Password(PASSWORD, "replacement-password"));
    assertThatThrownBy(() -> auth.refresh(user.refresh())).isInstanceOf(Problem.class);
    assertThat(auth.login(new Login(user.me().email(), "replacement-password")).me().id())
        .isEqualTo(user.me().id());
  }

  @Test
  void ownerBoundUploadAndDownload() throws Exception {
    var a = account();
    var b = account();
    var folder = drive.folder(a.me().id(), new Folder("Work", null));
    var other = new Cookie("cv_access", b.access());
    mvc.perform(
            multipart("/api/files/upload")
                .file(sample())
                .cookie(other)
                .param("parentId", folder.id().toString())
                .header("X-CloudVault", "1"))
        .andExpect(status().isNotFound());
    mvc.perform(
            multipart("/api/files/upload")
                .file(sample())
                .cookie(new Cookie("cv_access", a.access()))
                .header("X-CloudVault", "1"))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.objectKey").doesNotExist());
    var file =
        items.findByOwnerId(a.me().id()).stream().filter(i -> !i.folder).findFirst().orElseThrow();
    assertThat(file.bytes).isEqualTo(6);
    assertThat(file.objectKey).doesNotContain(file.name);
    String path = "/api/files/" + file.id + "/download";
    mvc.perform(get(path)).andExpect(status().isUnauthorized());
    mvc.perform(get(path).cookie(other)).andExpect(status().isNotFound());
    mvc.perform(delete("/api/items/" + file.id).cookie(other).header("X-CloudVault", "1"))
        .andExpect(status().isNotFound());
    when(storage.getObjectSize(file.objectKey)).thenReturn(6L);
    when(storage.generatePresignedDownloadUrl(file.objectKey, file.name))
        .thenReturn(java.net.URI.create("https://example.test/object").toURL());
    mvc.perform(get(path).cookie(new Cookie("cv_access", a.access()))).andExpect(status().isOk());
  }

  @Test
  void treeLifecycle() {
    UUID owner = account().me().id();
    var root = drive.folder(owner, new Folder("Root", null));
    var nested = drive.folder(owner, new Folder("Child", root.id()));
    assertThat(nested.parentId()).isEqualTo(root.id());
    assertThatThrownBy(() -> drive.edit(owner, root.id(), new Edit(null, null, true, nested.id())))
        .isInstanceOf(Problem.class);
    var file = drive.upload(owner, null, sample());
    var changed = drive.edit(owner, file.id(), new Edit("after.txt", true, true, nested.id()));
    assertThat(changed.name()).isEqualTo("after.txt");
    assertThat(changed.parentId()).isEqualTo(nested.id());
    assertThat(changed.starred()).isTrue();
    drive.trash(owner, root.id());
    assertThat(drive.list(owner)).allMatch(i -> i.trashRoot().equals(root.id()));
    assertThat(items.used(owner)).isEqualTo(6);
    assertThatThrownBy(() -> drive.upload(owner, null, sample())).isInstanceOf(Problem.class);
    drive.restore(owner, root.id());
    assertThat(drive.list(owner)).allMatch(i -> i.deleted() == null);
    drive.trash(owner, file.id());
    drive.trash(owner, root.id());
    drive.purge(owner, root.id());
    drive.restore(owner, file.id());
    assertThat(drive.list(owner).getFirst().parentId()).isNull();
    drive.trash(owner, file.id());
    drive.purge(owner, null);
    assertThat(items.used(owner)).isZero();
  }

  @Test
  void sharing() {
    UUID a = account().me().id(), b = account().me().id();
    UUID id = drive.upload(a, null, sample()).id();
    assertThatThrownBy(() -> drive.share(b, id, 1)).isInstanceOf(Problem.class);
    assertThatThrownBy(() -> drive.share(a, id, 2)).isInstanceOf(Problem.class);
    assertThatThrownBy(() -> drive.info("invalid")).hasMessageContaining("invalid");
    String token = drive.share(a, id, 1).split("/s/")[1];
    assertThat(drive.info(token).name()).isEqualTo("note.txt");
    Link link = links.findByOwnerIdOrderByCreatedAtDesc(a).getFirst();
    assertThat(link.tokenHash).isNotEqualTo(token);
    assertThatThrownBy(() -> drive.revoke(b, link.id)).isInstanceOf(Problem.class);
    link.expiresAt = Instant.now().minusSeconds(2);
    links.save(link);
    assertThatThrownBy(() -> drive.info(token)).hasMessageContaining("expired");
    String next = drive.share(a, id, 24).split("/s/")[1];
    drive.revoke(a, drive.shares(a).getFirst().id());
    assertThatThrownBy(() -> drive.info(next)).hasMessageContaining("revoked");
    String last = drive.share(a, id, 168).split("/s/")[1];
    drive.trash(a, id);
    drive.restore(a, id);
    assertThatThrownBy(() -> drive.info(last)).hasMessageContaining("revoked");
  }

  @Test
  void concurrentQuota() throws Exception {
    UUID owner = account().me().id();
    var barrier = new CyclicBarrier(2);
    try (var pool = Executors.newFixedThreadPool(2)) {
      Callable<Integer> attempt =
          () -> {
            barrier.await();
            try {
              // Different contents exercise physical quota even with duplicate detection.
              var payload = new byte[6];
              new java.security.SecureRandom().nextBytes(payload);
              drive.upload(
                  owner, null, new MockMultipartFile("file", "note.txt", "text/plain", payload));
              return 201;
            } catch (Problem p) {
              return p.status;
            }
          };
      var one = pool.submit(attempt);
      var two = pool.submit(attempt);
      assertThat(List.of(one.get(10, TimeUnit.SECONDS), two.get(10, TimeUnit.SECONDS)))
          .containsExactlyInAnyOrder(201, 413);
    }
    assertThat(items.used(owner)).isEqualTo(6);
  }

  @Test
  void rateLimitsPublicRequestsPerPeer() throws Exception {
    // A minute boundary can occur during the test.
    int status = 0;
    for (int i = 0; i < 242 && status != 429; i++) {
      status =
          mvc.perform(
                  get("/api/public/requests/unknown")
                      .with(
                          request -> {
                            request.setRemoteAddr("192.0.2.105");
                            return request;
                          }))
              .andReturn()
              .getResponse()
              .getStatus();
      assertThat(status).isIn(404, 429);
    }
    assertThat(status).isEqualTo(429);
    mvc.perform(
            get("/api/public/requests/unknown")
                .with(
                    request -> {
                      request.setRemoteAddr("192.0.2.106");
                      return request;
                    }))
        .andExpect(status().isNotFound());
  }

  @Autowired PrivateVault vault;

  @Test
  void vaultEnforcesQuotaAndReservesDistinctNonces() {
    var a = account().me().id();
    var setup =
        new PrivateVault.Setup(
            Base64.getEncoder().encodeToString(new byte[32]),
            Base64.getEncoder().encodeToString(new byte[52]));
    vault.create(a, setup);
    var upload =
        new MockMultipartFile("file", "sealed.bin", "application/octet-stream", new byte[48]);
    assertThatThrownBy(() -> vault.put(a, UUID.randomUUID(), setup.verifier(), upload))
        .isInstanceOf(Problem.class)
        .hasMessageContaining("Insufficient space");
    var account = accounts.findById(a).orElseThrow();
    account.quota = 100;
    accounts.save(account);
    assertThatThrownBy(() -> vault.put(a, UUID.randomUUID(), setup.verifier(), upload))
        .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    assertThat(vault.state(a).files()).isEmpty();
  }

  @Test
  void failedSizeCheckDoesNotSpendLastDownload() {
    var a = account().me().id();
    var file = drive.upload(a, null, sample());
    var key = items.findById(file.id()).orElseThrow().objectKey;
    var token =
        drive.share(a, file.id(), new DurationChoice(0, 1, null, Instant.now().plusSeconds(60)))
            .split("/s/")[1];
    when(storage.getObjectSize(key)).thenReturn(0L, 6L);
    assertThatThrownBy(() -> drive.deliver(token, null, false)).isInstanceOf(Problem.class);
    assertThat(drive.info(token).remaining()).isEqualTo(1);
    drive.deliver(token, null, false);
    assertThatThrownBy(() -> drive.deliver(token, null, false)).hasMessageContaining("limit");
    assertThat(drive.shares(a).getFirst().downloads()).isEqualTo(1);
  }

  @Test
  void compensation() {
    UUID a = account().me().id();
    doThrow(new IllegalStateException("object store failure"))
        .when(storage)
        .uploadObject(anyString(), any(), anyLong());
    assertThatThrownBy(() -> drive.upload(a, null, sample()))
        .isInstanceOf(IllegalStateException.class);
    verify(storage, atLeastOnce()).deleteObject(anyString());
    assertThat(items.used(a)).isZero();
  }

  @Test
  void thumbnailsDoNotReorderRecentFiles() {
    UUID owner = account().me().id();
    UUID id = drive.upload(owner, null, sample()).id();
    var original = items.findById(id).orElseThrow();
    when(storage.getObjectSize(original.objectKey)).thenReturn(original.bytes);
    drive.content(owner, id, null, false);
    assertThat(items.findById(id).orElseThrow().accessedAt).isEqualTo(original.accessedAt);
    drive.content(owner, id, null, true);
    assertThat(items.findById(id).orElseThrow().accessedAt).isAfter(original.accessedAt);
  }

  @Test
  void globalLimitRejectsAnUploadWithinTheAccountQuota() {
    UUID owner = account().me().id();
    Account a = accounts.findById(owner).orElseThrow();
    a.quota = 20000;
    accounts.save(a);
    var large =
        new MockMultipartFile("file", "test.bin", "application/octet-stream", new byte[10001]);
    assertThatThrownBy(() -> drive.upload(owner, null, large))
        .isInstanceOf(Problem.class)
        .hasMessageContaining("Service storage limit");
    assertThat(items.used(owner)).isZero();
  }

  @Test
  void activeNamesAreUniqueEvenAtRoot() {
    UUID owner = account().me().id();
    var folder = drive.folder(owner, new Folder("Reports", null));
    assertThatThrownBy(() -> drive.folder(owner, new Folder("REPORTS", null)))
        .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    drive.trash(owner, folder.id());
    drive.folder(owner, new Folder("reports", null));
    assertThatThrownBy(() -> drive.restore(owner, folder.id()))
        .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    assertThat(drive.list(owner)).filteredOn(i -> i.deleted() != null).hasSize(1);
  }

  @Test
  void invalidFormAndMissingContent() throws Exception {
    mvc.perform(
            post("/api/auth/register")
                .header("X-CloudVault", "1")
                .contentType("application/json")
                .content("{}"))
        .andExpect(status().isBadRequest());
    UUID owner = account().me().id();
    UUID id = drive.upload(owner, null, sample()).id();
    when(storage.getObjectSize(anyString()))
        .thenThrow(new Problem(404, "File content is missing."));
    assertThatThrownBy(() -> drive.content(owner, id, null, true)).hasMessageContaining("missing");
  }

  @Test
  void namesAndTypes() {
    for (String s :
        List.of("../path", "dir\\file", "..", "nul.txt", "bad\rname", " ", "x".repeat(201)))
      assertThatThrownBy(() -> Names.safe(s)).isInstanceOf(Problem.class);
    assertThat(Names.type("untrusted.html")).isEqualTo("application/octet-stream");
    assertThat(Names.type("untrusted.svg")).isEqualTo("application/octet-stream");
  }
}
