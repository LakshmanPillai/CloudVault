package com.cloudvault.repository;

import com.cloudvault.entity.Item;
import java.util.*;
import org.springframework.data.jpa.repository.*;

public interface Items extends JpaRepository<Item, UUID> {
  List<Item> findByOwnerId(UUID owner);

  Optional<Item> findByIdAndOwnerId(UUID id, UUID owner);

  long countByOwnerId(UUID owner);

  @Query(
      value =
          "select (select coalesce(sum(bytes),0) from stored_objects where owner_id=?1) + (select"
              + " coalesce(sum(bytes),0) from sealed_files where owner_id=?1)",
      nativeQuery = true)
  long used(UUID owner);

  @Query(
      value =
          "select (select coalesce(sum(bytes),0) from stored_objects) + (select"
              + " coalesce(sum(bytes),0) from sealed_files) + (select coalesce(sum(bytes),0) from"
              + " pending_deletes)",
      nativeQuery = true)
  long total();

  @Query(
      value = "select coalesce(sum((refs-1)*bytes),0) from stored_objects where owner_id=?1",
      nativeQuery = true)
  long saved(UUID owner);
}
