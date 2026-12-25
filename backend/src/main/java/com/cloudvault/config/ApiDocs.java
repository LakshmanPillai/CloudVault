package com.cloudvault.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.StringSchema;
import io.swagger.v3.oas.models.parameters.HeaderParameter;
import org.springdoc.core.customizers.OperationCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.bind.annotation.GetMapping;

@Configuration
public class ApiDocs {
  @Bean
  OpenAPI schema() {
    return new OpenAPI()
        .info(
            new Info()
                .title("CloudVault API")
                .version("1.0")
                .description(
                    "Private routes use HttpOnly cookies. Log in through the app on the same host."
                        + " Writes require X-CloudVault and the configured frontend origin. Public"
                        + " shares authorize only one file."));
  }

  @Bean
  OperationCustomizer writeHeader() {
    return (operation, handler) -> {
      if (!handler.hasMethodAnnotation(GetMapping.class)) {
        operation.addParametersItem(
            new HeaderParameter()
                .name("X-CloudVault")
                .required(true)
                .description("Required request marker for state changes")
                .schema(new StringSchema()._default("1")));
      }
      return operation;
    };
  }
}
