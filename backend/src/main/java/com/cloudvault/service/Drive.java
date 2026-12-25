package com.cloudvault.service;

import com.cloudvault.config.Settings;
import com.cloudvault.dto.Models.*;
import com.cloudvault.entity.*;
import com.cloudvault.exception.Problem;
import com.cloudvault.repository.*;
import com.cloudvault.security.Tokens;
import com.cloudvault.storage.ObjectStorage;
import java.io.*;
import java.time.*;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;

@Service
@Transactional
public class Drive {
  private final Items items;
  private final Accounts accounts;
  private final Links links;
  private final Settings settings;
  private final ObjectStorage storage;
  private final ObjectsIndex objects;
  private final LinkPasswords passwords;
  private final Activity activity;

  public Drive(
      Items items,
      Accounts accounts,
      Links links,
      Settings settings,
      ObjectStorage storage,
      ObjectsIndex objects,
      LinkPasswords passwords,
      Activity activity) {
    this.activity = activity;
    this.passwords = passwords;
    this.items = items;
    this.accounts = accounts;
    this.links = links;
    this.settings = settings;
    this.storage = storage;
    this.objects = objects;
  }

  private Account lock(UUID owner) {
    return accounts.lock(owner).orElseThrow(Problem::unauthorized);
  }

  private Item active(UUID owner, UUID id) {
    return items
        .findByIdAndOwnerId(id, owner)
        .filter(i -> i.deletedAt == null)
        .orElseThrow(Problem::missing);
  }

  private void parent(UUID owner, UUID target, UUID moving) {
    while (target != null) {
      if (target.equals(moving)) throw Problem.invalid("A folder cannot contain itself.");
      Item folder = active(owner, target);
      if (!folder.folder) throw Problem.invalid("Select a folder.");
      target = folder.parentId;
    }
  }

  private Item create(UUID owner, UUID parentId, String name, boolean folder) {
    if (items.countByOwnerId(owner) >= settings.items())
      throw new Problem(409, "Item limit reached. Empty trash to make room.");
    parent(owner, parentId, null);
    Item i = new Item();
    i.id = UUID.randomUUID();
    i.ownerId = owner;
    i.parentId = parentId;
    i.name = Names.safe(name);
    i.folder = folder;
    i.createdAt = i.updatedAt = i.accessedAt = Instant.now();
    return i;
  }

  public List<Entry> list(UUID owner) {
    return items.findByOwnerId(owner).stream().map(Entry::new).toList();
  }

  public Entry folder(UUID owner, Folder input) {
    lock(owner);
    return new Entry(items.save(create(owner, input.parentId(), input.name(), true)));
  }

  public Entry upload(UUID owner, UUID parentId, MultipartFile file) {
    return upload(owner, parentId, file, false);
  }

  @Transactional(noRollbackFor = ObjectsIndex.Duplicate.class)
  public Entry upload(UUID owner, UUID parentId, MultipartFile file, boolean keepCopy) {
    return store(owner, parentId, file, keepCopy, false);
  }

  Entry receive(UUID owner, UUID parentId, MultipartFile file) {
    return store(owner, parentId, file, true, true);
  }

  private Entry store(
      UUID owner, UUID parentId, MultipartFile file, boolean keepCopy, boolean submission) {
    long size = file.getSize();
    if (size > settings.upload()) throw new Problem(413, "File exceeds the upload limit.");
    String digest = objects.digest(file);
    accounts.lockCapacity();
    Account account = lock(owner);
    Item i = create(owner, parentId, file.getOriginalFilename(), false);
    i.originalName = i.name;
    i.bytes = size;
    i.mime = Names.type(i.name);
    if (submission) {
      // Apply the same admission rules to matching and non-matching bytes.
      if (size > account.quota - items.used(owner) || size > settings.capacity() - items.total())
        throw new Problem(413, "This request cannot accept more data.");
      i.name = objects.available(owner, parentId, i.name);
    }
    var existing = objects.find(owner, size, digest);
    if (existing.isPresent()) {
      var match = existing.get();
      if (!keepCopy) throw new ObjectsIndex.Duplicate(match.name(), match.location());
      if (storage.getObjectSize(match.key()) != size)
        throw new Problem(503, "Stored file unavailable.");
      i.objectKey = match.key();
      if (!submission) i.name = objects.available(owner, parentId, i.name);
      items.saveAndFlush(i);
      if (!submission) activity.record(owner, Activity.Category.Files, "Uploaded a copy", i.name);
      return new Entry(i);
    }
    if (size > account.quota - items.used(owner))
      throw new Problem(413, "Storage full. Empty trash or choose a smaller file.");
    if (size > settings.capacity() - items.total())
      throw new Problem(413, "Service storage limit reached.");
    i.objectKey = "objects/" + UUID.randomUUID();
    objects.add(owner, i.objectKey, size, digest);
    items.saveAndFlush(i);
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCompletion(int status) {
            if (status == STATUS_ROLLED_BACK) storage.deleteObject(i.objectKey);
          }
        });
    try (InputStream in = file.getInputStream()) {
      storage.uploadObject(i.objectKey, in, size);
    } catch (IOException e) {
      throw Problem.invalid("Could not read the upload.");
    }
    if (!submission) activity.record(owner, Activity.Category.Files, "File uploaded", i.name);
    return new Entry(i);
  }

  public Entry edit(UUID owner, UUID id, Edit change) {
    lock(owner);
    Item i = active(owner, id);
    if (change.move()) {
      parent(owner, change.parentId(), i.id);
      i.parentId = change.parentId();
    }
    if (change.name() != null) i.name = Names.safe(change.name());
    if (change.starred() != null) i.starred = change.starred();
    i.updatedAt = i.accessedAt = Instant.now();
    return new Entry(i);
  }

  public Entry visit(UUID owner, UUID id) {
    lock(owner);
    Item i = active(owner, id);
    i.accessedAt = Instant.now();
    return new Entry(i);
  }

  public void trash(UUID owner, UUID id) {
    lock(owner);
    Item root = active(owner, id);
    var children =
        items.findByOwnerId(owner).stream()
            .filter(i -> i.parentId != null && i.deletedAt == null)
            .collect(Collectors.groupingBy(i -> i.parentId));
    Deque<Item> queue = new ArrayDeque<>();
    queue.add(root);
    var affected = new HashSet<UUID>();
    Instant now = Instant.now();
    while (!queue.isEmpty()) {
      Item i = queue.remove();
      i.deletedAt = now;
      i.trashRoot = id;
      affected.add(i.id);
      queue.addAll(children.getOrDefault(i.id, List.of()));
    }
    for (Link l : links.findByOwnerIdOrderByCreatedAtDesc(owner))
      if (affected.contains(l.fileId) && l.revokedAt == null) {
        l.revokedAt = now;
        activity.record(owner, Activity.Category.Sharing, "Link revoked", "Moved to Trash");
      }
    activity.record(owner, Activity.Category.Files, "Moved to Trash", root.name);
  }

  // Independent deletions remain independent when ancestors are restored or purged.
  private List<Item> deleted(UUID owner, UUID root) {
    List<Item> tree =
        items.findByOwnerId(owner).stream()
            .filter(i -> i.deletedAt != null && (root == null || root.equals(i.trashRoot)))
            .toList();
    if (root != null && tree.isEmpty()) throw Problem.missing();
    return tree;
  }

  public void restore(UUID owner, UUID id) {
    lock(owner);
    for (Item i : deleted(owner, id)) {
      if (i.id.equals(id)
          && i.parentId != null
          && items.findByIdAndOwnerId(i.parentId, owner).filter(p -> p.deletedAt == null).isEmpty())
        i.parentId = null;
      if (i.id.equals(id))
        activity.record(owner, Activity.Category.Files, "Restored from Trash", i.name);
      i.deletedAt = null;
      i.trashRoot = null;
      i.updatedAt = i.accessedAt = Instant.now();
    }
  }

  public void purge(UUID owner, UUID root) {
    lock(owner);
    var tree = deleted(owner, root);
    var purging = tree.stream().map(i -> i.id).collect(Collectors.toSet());
    for (Item i : items.findByOwnerId(owner))
      if (purging.contains(i.parentId) && !purging.contains(i.id)) i.parentId = null;
    for (Item i : tree) {
      activity.record(owner, Activity.Category.Files, "Permanently deleted", i.name);
      items.delete(i);
    }
  }

  private Item file(UUID owner, UUID id) {
    Item i = active(owner, id);
    if (i.folder) throw Problem.invalid("Select a file.");
    return i;
  }

  public String share(UUID owner, UUID id, int hours) {
    return share(owner, id, new DurationChoice(hours, null, null, null));
  }

  public String share(UUID owner, UUID id, DurationChoice options) {
    int hours = options.hours();
    Integer maximum = options.limit();
    if (maximum != null && (maximum < 1 || maximum > 10000))
      throw Problem.invalid("Choose between 1 and 10,000 downloads.");
    lock(owner);
    var shared = file(owner, id);
    if (options.expires() == null && !Set.of(1, 24, 168).contains(hours))
      throw Problem.invalid("Choose 1, 24 or 168 hours.");
    if (links.findByOwnerIdOrderByCreatedAtDesc(owner).size() >= 500)
      throw new Problem(409, "Sharing limit reached.");
    String token = Tokens.generate();
    Link link = new Link();
    link.id = UUID.randomUUID();
    link.fileId = id;
    link.ownerId = owner;
    link.createdAt = Instant.now();
    link.expiresAt =
        options.expires() == null
            ? link.createdAt.plus(Duration.ofHours(hours))
            : options.expires();
    if (!link.expiresAt.isAfter(link.createdAt)
        || link.expiresAt.isAfter(link.createdAt.plus(Duration.ofDays(365))))
      throw Problem.invalid("Choose an expiration within the next year.");
    link.downloadLimit = maximum;
    link.passwordHash = passwords.hash(options.password());
    link.tokenHash = Tokens.hash(token);
    links.save(link);
    activity.record(owner, Activity.Category.Sharing, "Link created", shared.name);
    return settings.origin() + "/s/" + token;
  }

  public List<Shared> shares(UUID owner) {
    Map<UUID, Item> files =
        items.findByOwnerId(owner).stream()
            .collect(Collectors.toMap(i -> i.id, Function.identity()));
    return links.findByOwnerIdOrderByCreatedAtDesc(owner).stream()
        .filter(l -> files.containsKey(l.fileId))
        .map(l -> new Shared(l, files.get(l.fileId)))
        .toList();
  }

  public void revoke(UUID owner, UUID id) {
    lock(owner);
    Link link = links.findByIdAndOwnerId(id, owner).orElseThrow(Problem::missing);
    if (link.revokedAt == null) {
      link.revokedAt = Instant.now();
      activity.record(
          owner, Activity.Category.Sharing, "Link revoked", file(owner, link.fileId).name);
    }
  }

  private Link validate(String token) {
    var link =
        links
            .findByTokenHash(Tokens.hash(token))
            .orElseThrow(() -> new Problem(404, "This link is invalid."));
    if (link.revokedAt != null) throw new Problem(410, "This link has been revoked.");
    if (!link.expiresAt.isAfter(Instant.now())) throw new Problem(410, "This link has expired.");
    if (link.downloadLimit != null && link.downloads >= link.downloadLimit)
      throw new Problem(410, "This link has reached its download limit.");
    return link;
  }

  public PublicFile info(String token) {
    Link l = validate(token);
    Item i = file(l.ownerId, l.fileId);
    activity.record(l.ownerId, Activity.Category.Sharing, "Link opened", i.name);
    boolean protect = l.passwordHash != null;
    return new PublicFile(
        protect ? "Password-protected file" : i.name,
        protect ? 0 : i.bytes,
        protect ? null : i.mime,
        l.expiresAt,
        l.remaining(),
        protect);
  }

  public String legacyDownload(String token) {
    unrestricted(validate(token));
    return settings.origin() + "/api/public/shares/" + token + "/content";
  }

  private void unrestricted(Link link) {
    if (link.passwordHash != null || link.downloadLimit != null)
      throw new Problem(403, "This link requires an authorized download.");
  }

  // Commit the reservation before the controller opens the object stream.
  public Content deliver(String token, String password, boolean legacy) {
    Link link = validate(token);
    if (legacy) unrestricted(link);
    passwords.check(password, link.passwordHash);
    Item item = file(link.ownerId, link.fileId);
    if (storage.getObjectSize(item.objectKey) != item.bytes)
      throw new Problem(503, "Content size mismatch.");
    // Lock the activity owner before the link row, matching revoke/trash. Failed admissions roll
    // back.
    activity.record(
        link.ownerId, Activity.Category.Sharing, "Shared download authorized", item.name);
    if (links.reserve(link.id) != 1) throw new Problem(410, "This link is no longer available.");
    return new Content(item.objectKey, item.name, item.bytes, item.mime);
  }

  public String download(UUID owner, UUID id) {
    var item = content(owner, id, null, true);
    String url = storage.generatePresignedDownloadUrl(item.key(), item.name()).toString();
    activity.record(owner, Activity.Category.Files, "Download authorized", item.name());
    return url;
  }

  public record Content(String key, String name, long bytes, String mime) {}

  public Content content(UUID owner, UUID id, String token, boolean recordAccess) {
    if (token != null) {
      Link l = validate(token);
      unrestricted(l);
      owner = l.ownerId;
      id = l.fileId;
    } else if (recordAccess) lock(owner);
    Item i = file(owner, id);
    if (token == null && recordAccess) i.accessedAt = Instant.now();
    if (storage.getObjectSize(i.objectKey) != i.bytes)
      throw new Problem(503, "Content size mismatch.");
    if (token != null && !i.mime.equals("application/octet-stream"))
      activity.record(owner, Activity.Category.Sharing, "Shared preview authorized", i.name);
    return new Content(i.objectKey, i.name, i.bytes, i.mime);
  }
}
