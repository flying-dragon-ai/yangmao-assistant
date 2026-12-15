#!/bin/sh
# Build only the runtime needed by the collector, confined to its own directory.
set -eu
dir=/opt/yangmao/runtime-24.21.0
test ! -e "$dir"
mkdir -p "$dir"
cd "$dir"
file=node-v24.21.0-linux-x64.tar.xz
curl -fsSL --connect-timeout 10 --max-time 180 --retry 1 "https://nodejs.org/dist/v24.21.0/$file" -o "$file"
printf '%s  %s\n' fd8e59d5a511510f6a298afb548f18c7d2b1be404d8b4a27d94fbe49f56cb2d6 "$file" | sha256sum -c -
mkdir -p root/usr/bin
tar -xJf "$file" --strip-components=2 -C root/usr/bin node-v24.21.0-linux-x64/bin/node
tar -xJf "$file" --strip-components=1 node-v24.21.0-linux-x64/LICENSE
ldd root/usr/bin/node | awk '{for(i=1;i<=NF;i++)if($i~/^\//)print $i}' | while read -r f; do cp -L --parents "$f" root; done
printf 'FROM scratch\nCOPY root/ /\nCOPY LICENSE /usr/share/node/LICENSE\nENV PATH=/usr/bin\n' > Dockerfile
printf '*\n!root/\n!root/**\n!LICENSE\n!Dockerfile\n' > .dockerignore
docker build -q -t yangmao-node:24.21.0 .
docker run --rm --network=none --user 1000:1000 --cap-drop ALL --read-only yangmao-node:24.21.0 node --version
