FROM rust:1.99.1-trixie@sha256:8a4e90c7946b74626488b1446f712c0fe0ed1a596cbd3d871684bc9c5433ae07 AS build
WORKDIR /src
COPY verifier/spartan-verify/Cargo.toml verifier/spartan-verify/Cargo.lock ./
COPY verifier/spartan-verify/src ./src
RUN cargo build --release --locked

FROM python:3.14.0-slim-trixie@sha256:0aecac02dc3d4c5dbb024b753af084cafe41f5416e02193f1ce345d671ec966e
WORKDIR /app
COPY --from=build /src/target/release/spartan-verify /usr/local/bin/spartan-verify
COPY worker/container-verify.py /app/container-verify.py
COPY worker/generated/container-vk /app/vk
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["python3", "-I", "/app/container-verify.py"]
