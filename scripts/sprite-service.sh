#!/bin/sh
# Registers the app as the Sprite's "http" service, from your own computer: scripts/sprite-service.sh <sprite name>
#
# Use this and not `sprite-env services create` on the Sprite. A service made that way was gone after a full stop, and
# the public address answered 502 until it was registered again (seen on 31 December 2026).
set -eu
sprite="${1:?Give the name of the Sprite}"
node=/usr/local/share/mise/installs/node/26/bin
exec fly sprites services register "$sprite" http \
  --port 3000 --cwd /home/sprite/TillWise --restart always --stop-signal TERM --stop-grace 20s \
  --description "TILLWISE web app and agent" \
  -e NODE_ENV=production -e PORT=3000 -e HOSTNAME=0.0.0.0 -e "PATH=$node:/usr/local/share/mise/shims:/usr/bin:/bin" \
  -- "$node/node" node_modules/next/dist/bin/next start
