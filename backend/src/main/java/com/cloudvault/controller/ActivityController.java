package com.cloudvault.controller;

import com.cloudvault.service.Activity;
import com.cloudvault.service.Activity.*;
import java.util.UUID;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/activity")
public class ActivityController {
  private final Activity activity;

  public ActivityController(Activity activity) {
    this.activity = activity;
  }

  @GetMapping
  public Timeline timeline(
      @AuthenticationPrincipal UUID owner,
      @ParameterObject @ModelAttribute Filter filter,
      @RequestParam(defaultValue = "0") int page) {
    return activity.timeline(owner, filter, page);
  }

  @GetMapping(value = "/export", produces = "text/csv;charset=UTF-8")
  public ResponseEntity<String> export(
      @AuthenticationPrincipal UUID owner, @ParameterObject @ModelAttribute Filter filter) {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .header("Content-Disposition", "attachment; filename=cloudvault-activity.csv")
        .body(activity.csv(owner, filter));
  }
}
