package com.cloudvault.exception;

import java.util.Map;
import org.slf4j.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import software.amazon.awssdk.core.exception.SdkException;

@RestControllerAdvice
public class Errors {
  private static final Logger log = LoggerFactory.getLogger(Errors.class);

  @ExceptionHandler(com.cloudvault.service.ObjectsIndex.Duplicate.class)
  ResponseEntity<Map<String, Object>> duplicate(com.cloudvault.service.ObjectsIndex.Duplicate e) {
    return ResponseEntity.status(409)
        .body(
            Map.of(
                "message",
                e.getMessage(),
                "duplicate",
                Map.of("name", e.filename, "location", e.location)));
  }

  @ExceptionHandler(Exception.class)
  ResponseEntity<Map<String, String>> handle(Exception e) {
    if (e instanceof Problem p) return error(p.status, p.getMessage());
    if (e instanceof MaxUploadSizeExceededException)
      return error(413, "File exceeds the upload limit.");
    if (e instanceof DataIntegrityViolationException)
      return error(409, "A record with this name already exists.");
    if (e instanceof SdkException) return error(503, "Object storage is unavailable. Try again.");
    if (e instanceof ErrorResponse r && r.getStatusCode().is4xxClientError())
      return error(r.getStatusCode().value(), "Check the supplied fields and try again.");
    if (e instanceof org.springframework.beans.TypeMismatchException)
      return error(400, "Invalid identifier.");
    log.error("Request failed with {}", e.getClass().getSimpleName());
    return error(500, "Could not complete this request. Try again.");
  }

  private ResponseEntity<Map<String, String>> error(int status, String message) {
    return ResponseEntity.status(status).body(Map.of("message", message));
  }
}
