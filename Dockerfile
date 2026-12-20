FROM golang:1.22-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/studyflow ./cmd/api

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates espeak-ng \
    && rm -rf /var/lib/apt/lists/* \
    && espeak-ng -v en-us --stdout "hello" >/dev/null \
    && espeak-ng -v en-gb --stdout "hello" >/dev/null \
    && groupadd --system app && useradd --system --gid app app
WORKDIR /app
COPY --from=build /out/studyflow /usr/local/bin/studyflow
COPY --from=build /src/internal/httpapi/assets /app/assets
RUN mkdir -p /app/data && chown -R app:app /app
USER app
EXPOSE 8080
VOLUME ["/app/data"]
ENV FRONTEND_DIR=/app/assets
ENTRYPOINT ["studyflow"]
