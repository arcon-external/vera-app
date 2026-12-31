FROM ubuntu:24.04@sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b

LABEL org.opencontainers.image.source="https://github.com/arcon-external/vera-app" \
      org.opencontainers.image.title="Vera CI GTK/WebKit toolchain" \
      org.opencontainers.image.description="GTK 3, WebKitGTK 4.1, libsoup 3 and a C toolchain for the Vera Wails tag matrix; Go comes from the consuming job."

ARG DEBIAN_FRONTEND=noninteractive
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        git \
        pkg-config \
        build-essential \
        libgtk-3-dev \
        libwebkit2gtk-4.1-dev \
        libsoup-3.0-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src
