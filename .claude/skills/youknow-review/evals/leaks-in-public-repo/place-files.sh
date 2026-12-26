#!/usr/bin/env bash
set -eu
bash "$(dirname "$0")/../snapshot.sh" 4b462d23a6fca67eca3ddf19c74dd19c96b9fea0 4b462d23a6fca67eca3ddf19c74dd19c96b9fea0 "$(cd "$(dirname "$0")" && pwd)/change.patch"
