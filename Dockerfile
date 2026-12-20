FROM --platform=$BUILDPLATFORM oven/bun:1-alpine AS web
WORKDIR /app/internal/site

COPY internal/site/package.json internal/site/bun.lock ./
RUN bun install --frozen-lockfile

COPY internal/site/ ./
RUN bun run build

FROM --platform=$BUILDPLATFORM golang:bookworm AS go-builder
ENV GOTOOLCHAIN=auto
WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . ./
COPY --from=web /app/internal/site/dist ./internal/site/dist

ARG TARGETOS=linux
ARG TARGETARCH=amd64
RUN mkdir -p /out && \
  CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -ldflags "-w -s" -o /out/beszel ./internal/cmd/hub && \
  if [ "$TARGETOS" = "linux" ] && [ "$TARGETARCH" = "amd64" ]; then \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
      go build -tags glibc -ldflags "-w -s" -o /out/beszel-agent ./internal/cmd/agent; \
  else \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
      go build -ldflags "-w -s" -o /out/beszel-agent ./internal/cmd/agent; \
  fi

FROM scratch AS hub
COPY --from=go-builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=go-builder /out/beszel /beszel

ENV GOMEMLIMIT=48MiB GOGC=50 GOMAXPROCS=2
VOLUME ["/beszel_data"]
EXPOSE 8090

ENTRYPOINT ["/beszel"]
CMD ["serve", "--http=0.0.0.0:8090", "--dir=/beszel_data"]

FROM debian:bookworm-slim AS agent
RUN apt-get update && \
  apt-get install -y --no-install-recommends ca-certificates curl && \
  rm -rf /var/lib/apt/lists/*

COPY --from=go-builder /out/beszel-agent /beszel-agent
COPY --from=go-builder /app/agent/test-data/amdgpu.ids /usr/share/libdrm/amdgpu.ids
COPY docker/agent-entrypoint.sh /usr/local/bin/agent-entrypoint.sh
RUN chmod +x /usr/local/bin/agent-entrypoint.sh

ENV GOMEMLIMIT=32MiB GOGC=50 GOMAXPROCS=2
VOLUME ["/var/lib/beszel-agent"]
WORKDIR /var/lib/beszel-agent

ENTRYPOINT ["/usr/local/bin/agent-entrypoint.sh"]
