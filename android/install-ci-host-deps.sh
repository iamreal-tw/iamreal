#!/bin/sh
# Installs the Ubuntu 24.04 amd64 build prerequisites at reviewed revisions.
set -eu

packages=$(mktemp -d)
trap 'rm -rf "$packages"' EXIT
cd "$packages"

fetch() {
    path=$1
    sha256=$2
    name=${path##*/}
    curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
        --retry 5 --retry-delay 10 --retry-all-errors --connect-timeout 30 \
        --speed-limit 1024 --speed-time 60 \
        --output "$name" "https://archive.ubuntu.com/ubuntu/pool/main/$path"
    printf '%s  %s\n' "$sha256" "$name" | sha256sum --check --strict
}

m4=m4_1.4.19-4build1_amd64.deb
zlib=zlib1g_1.3.dfsg-3.1ubuntu2.3_amd64.deb
zlib_dev=zlib1g-dev_1.3.dfsg-3.1ubuntu2.3_amd64.deb
fetch "m/m4/$m4" 30ea715845a1863abd55d11e47ab91513130bf347852d4cdeae69e9d98fa795c
fetch "z/zlib/$zlib" 376249c8de139568221dbb242318cc8cb8f02299e3a62b7432948e1754fbddf9
fetch "z/zlib/$zlib_dev" 419902a649e1078f24596cdf31ced9c839519828790f59888056fcdcd58e8a28
sudo dpkg --install "$m4" "$zlib" "$zlib_dev"
