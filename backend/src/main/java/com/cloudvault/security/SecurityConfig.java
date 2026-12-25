package com.cloudvault.security;

import com.cloudvault.config.Settings;
import com.cloudvault.repository.Sessions;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.context.annotation.*;
import org.springframework.core.env.Environment;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.*;

@Configuration
public class SecurityConfig {
  @Bean
  BCryptPasswordEncoder passwords() {
    return new BCryptPasswordEncoder(11);
  }

  @Bean
  SecretKeySpec key(Settings s, Environment env) {
    boolean production = env.matchesProfiles("prod");
    if (production && (s.local() || s.provider().equals("minio")))
      throw new IllegalStateException("Use separate production credentials and storage");
    if ((production || !s.local())
        && (!s.secure()
            || !s.origin().startsWith("https://")
            || (!s.endpoint().isEmpty() && !s.endpoint().startsWith("https://"))
            || (!s.publicEndpoint().isEmpty() && !s.publicEndpoint().startsWith("https://"))))
      throw new IllegalStateException("Production requires HTTPS");
    if (s.local() && !s.origin().matches("http://(localhost|127[.]0[.]0[.]1):[0-9]+"))
      throw new IllegalStateException("Local settings require loopback");
    return new SecretKeySpec(s.secret().getBytes(StandardCharsets.UTF_8), "HmacSHA256");
  }

  @Bean
  JwtEncoder encoder(SecretKeySpec key) {
    return new NimbusJwtEncoder(new ImmutableSecret<>(key));
  }

  @Bean
  JwtDecoder decoder(SecretKeySpec key) {
    var decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
    decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer("cloudvault"));
    return decoder;
  }

  @Bean
  SecurityFilterChain security(
      HttpSecurity http, Settings settings, JwtDecoder jwt, Sessions sessions) throws Exception {
    var cors = new CorsConfiguration();
    cors.setAllowedOrigins(List.of(settings.origin()));
    cors.setAllowedMethods(List.of("GET", "POST", "PATCH", "DELETE", "OPTIONS"));
    cors.setAllowedHeaders(List.of("Content-Type", "X-CloudVault"));
    cors.setAllowCredentials(true);
    return http.cors(c -> c.configurationSource(request -> cors))
        // RequestGuard requires a non-simple header on every write, plus strict origin checks.
        .csrf(c -> c.disable())
        .logout(c -> c.disable())
        .sessionManagement(c -> c.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(
            c ->
                c.requestMatchers(
                        "/api/auth/register",
                        "/api/auth/login",
                        "/api/auth/refresh",
                        "/api/auth/logout",
                        "/api/public/**",
                        "/api/health",
                        "/swagger-ui/**",
                        "/swagger-ui.html",
                        "/v3/api-docs/**",
                        "/error")
                    .permitAll()
                    .anyRequest()
                    .authenticated())
        .exceptionHandling(
            c ->
                c.authenticationEntryPoint(
                    (req, res, e) -> RequestGuard.reject(res, 401, "Sign in to continue.")))
        .addFilterBefore(
            new RequestGuard(settings, jwt, sessions), UsernamePasswordAuthenticationFilter.class)
        .build();
  }
}
