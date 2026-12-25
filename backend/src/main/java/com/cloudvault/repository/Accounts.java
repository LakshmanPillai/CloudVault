package com.cloudvault.repository;

import com.cloudvault.entity.Account;
import jakarta.persistence.LockModeType;
import java.util.*;
import org.springframework.data.jpa.repository.*;

public interface Accounts extends JpaRepository<Account, UUID> {
  Optional<Account> findByEmail(String email);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("from Account where email = ?1")
  Optional<Account> lockEmail(String email);

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("from Account where id = ?1")
  Optional<Account> lock(UUID id);

  @Query(value = "select id from capacity_guard where id=1 for update", nativeQuery = true)
  int lockCapacity();
}
