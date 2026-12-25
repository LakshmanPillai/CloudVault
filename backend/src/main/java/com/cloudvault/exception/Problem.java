package com.cloudvault.exception;

public class Problem extends RuntimeException {
  public final int status;

  public Problem(int status, String message) {
    super(message);
    this.status = status;
  }

  public static Problem missing() {
    return new Problem(404, "Item not found.");
  }

  public static Problem unauthorized() {
    return new Problem(401, "Sign in to continue.");
  }

  public static Problem invalid(String message) {
    return new Problem(400, message);
  }
}
