package com.cloudvault.storage;

import java.io.InputStream;
import java.net.URL;

public interface ObjectStorage {
  void uploadObject(String key, InputStream content, long bytes);

  InputStream downloadObject(String key);

  void deleteObject(String key);

  URL generatePresignedDownloadUrl(String key, String name);

  boolean objectExists(String key);

  long getObjectSize(String key);
}
