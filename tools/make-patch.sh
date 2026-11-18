#!/bin/sh
# make-patch.sh <upstream mod folder> <changed mod folder> <mod name> <patch file>
#
# Writes the difference between an upstream mod (as pinned in upstream.lock.json) and our
# changed copy of it as a patch that install.sh applies with `git apply -p1` inside a folder
# holding <mod name>/. Herdr's generated files (jsconfig.json, *.d.ts) and gitview's
# machine-specific bin/ and config.json are left out on both sides.
#
# Run it after changing an upstream mod in your Herdr home, e.g.:
#   tools/make-patch.sh .cache/stage/wingman ~/.config/herdr-app/mods/wingman wingman patches/wingman.patch
set -eu
[ $# -eq 4 ] || { sed -n '2,10p' "$0"; exit 2; }
base="$1" changed="$2" name="$3" out="$4"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
copy() { rsync -a --exclude jsconfig.json --exclude '*.d.ts' --exclude .DS_Store --exclude bin --exclude config.json "$1/" "$2/"; }
mkdir -p "$work/a/$name" "$work/b/$name"
copy "$base" "$work/a/$name"
copy "$changed" "$work/b/$name"
# git diff --no-index exits 1 when the folders differ, which is the point here.
status=0
(cd "$work" && git diff --no-index --no-prefix --binary "a/$name" "b/$name") > "$work/patch" || status=$?
[ "$status" -le 1 ] || { echo "make-patch: git diff failed ($status)" >&2; exit 1; }
[ -s "$work/patch" ] || { echo "make-patch: $name has no changes; no patch written" >&2; exit 1; }
cp "$work/patch" "$out"
echo "make-patch: wrote $out ($(grep -c '^diff --git' "$out") files)"
