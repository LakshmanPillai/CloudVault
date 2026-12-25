FROM golang:1.25-bookworm AS build
WORKDIR /src
RUN curl -fsSL --retry 4 https://codeload.github.com/minio/minio/tar.gz/refs/tags/RELEASE.2025-10-15T17-29-55Z -o minio.tgz \
 && echo "be6d0bd3696c3a13a35f02d3a0280b64319c67918b4501c5c3d87f96d000085c  minio.tgz" | sha256sum -c - \
 && tar -xzf minio.tgz --strip-components=1
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOMEMLIMIT=1800MiB go build -p 3 -trimpath -ldflags="-s -w -X github.com/minio/minio/cmd.Version=2025-10-15T17:29:55Z -X github.com/minio/minio/cmd.ReleaseTag=RELEASE.2025-10-15T17-29-55Z" -o /bin/minio .
FROM alpine:3.23
COPY --from=build /bin/minio /usr/bin/minio
RUN mkdir /data && chown 10001 /data
USER 10001
ENTRYPOINT ["minio","server","/data","--quiet"]
