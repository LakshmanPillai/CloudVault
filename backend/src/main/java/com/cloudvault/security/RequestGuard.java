package com.cloudvault.security;

import com.cloudvault.config.Settings;
import com.cloudvault.repository.Sessions;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.web.filter.OncePerRequestFilter;

final class RequestGuard extends OncePerRequestFilter {
  private final Settings settings;
  private final JwtDecoder jwt;
  private final Sessions sessions;
  private final Map<String, Integer> counts = new HashMap<>();
  private long minute;

  RequestGuard(Settings settings, JwtDecoder jwt, Sessions sessions) {
    this.settings = settings;
    this.jwt = jwt;
    this.sessions = sessions;
  }

  private synchronized boolean allowed(String ip, boolean auth) {
    long now = System.currentTimeMillis() / 60000;
    if (minute != now) {
      minute = now;
      counts.clear();
    }
    return counts.size() < 20000 && counts.merge(ip + auth, 1, Integer::sum) <= (auth ? 40 : 120);
  }

  static void reject(HttpServletResponse res, int status, String message) throws IOException {
    res.setStatus(status);
    res.setContentType("application/json");
    res.getWriter().write("{\"message\":\"" + message + "\"}");
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest req, HttpServletResponse res, FilterChain chain)
      throws ServletException, IOException {
    String path = req.getServletPath();
    // Some servlet mappings expose only a request URI (also the MockMvc default).
    if (path.isEmpty()) path = req.getRequestURI().substring(req.getContextPath().length());
    boolean auth = path.startsWith("/api/auth/") && !req.getMethod().equals("GET");
    if ((auth || path.startsWith("/api/public/")) && !allowed(req.getRemoteAddr(), auth)) {
      reject(res, 429, "Too many requests. Wait a minute and try again.");
      return;
    }
    String origin = req.getHeader("Origin");
    if (!Set.of("GET", "HEAD", "OPTIONS").contains(req.getMethod())
        && (!"1".equals(req.getHeader("X-CloudVault"))
            || origin != null && !settings.origin().equals(origin))) {
      reject(res, 403, "Request origin or header rejected.");
      return;
    }
    if (req.getCookies() != null && !path.startsWith("/api/public/")) {
      for (Cookie cookie : req.getCookies())
        if (cookie.getName().equals("cv_access")) {
          try {
            var claims = jwt.decode(cookie.getValue());
            UUID owner = UUID.fromString(claims.getSubject());
            UUID sid = UUID.fromString(claims.getId());
            Instant now = Instant.now();
            if (claims.getExpiresAt().isAfter(now)
                && sessions.existsByIdAndOwnerIdAndExpiresAtAfter(sid, owner, now))
              SecurityContextHolder.getContext()
                  .setAuthentication(
                      UsernamePasswordAuthenticationToken.authenticated(owner, null, List.of()));
          } catch (JwtException | IllegalArgumentException ignored) {
            /* Remain anonymous */
          }
        }
    }
    chain.doFilter(req, res);
  }
}
