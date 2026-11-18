#!/bin/sh
# Installs the Overview layout into the Herdr desktop app. Run it again to update; a run
# that has nothing to change changes nothing.
#
#   ./install.sh [--home DIR] [--bin-dir DIR] [--copy] [--update-layout] [--force-keys] [--skip-check]
#
#   --home DIR        the Herdr app home (default: $HERDR_APP_HOME, else ~/.config/herdr-app)
#   --bin-dir DIR     where the space-log command is linked (default: ~/.local/bin)
#   --copy            copy this repo's own mods instead of linking them (default: link, so
#                     an edit here is live in Herdr at once)
#   --update-layout   replace layouts/overview-layout.json even if it is already there
#   --force-keys      bind this layout's keys even where another command has them
#   --skip-check      install without running herdr-app check (for when its checker process
#                     won't start; Herdr still reports a broken mod in `herdr-app status`)
#
# What it does:
#   1. fetches each upstream mod at the commit or release upstream.lock.json pins (cached in
#      .cache/), applies our patch to it (patches/), and checks every mod with
#      `herdr-app check` in a staging folder, before anything in the Herdr home changes
#   2. puts the upstream mods in <home>/mods (a mod it replaces that differs is backed up
#      in <home>/.overview-layout-backup/<time>/), and links (or copies) this repo's mods
#   3. adds layouts/overview-layout.json if it isn't there; merges keys.json's keys where
#      they are free; links space-log into --bin-dir
#   4. checks, without changing them, that Claude Code's and Devin's settings carry the
#      hooks and the allow rule this layout uses, and prints what is missing
set -eu

REPO=$(cd "$(dirname "$0")" && pwd)
HOME_DIR=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
BIN_DIR=$HOME/.local/bin
COPY= UPDATE_LAYOUT= FORCE_KEYS= SKIP_CHECK=
while [ $# -gt 0 ]; do
  case $1 in
    --skip-check) SKIP_CHECK=1 ;;
    --home) HOME_DIR=$2; shift ;;
    --bin-dir) BIN_DIR=$2; shift ;;
    --copy) COPY=1 ;;
    --update-layout) UPDATE_LAYOUT=1 ;;
    --force-keys) FORCE_KEYS=1 ;;
    -h|--help) sed -n '2,27p' "$0"; exit 0 ;;
    *) echo "install: unknown argument $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf 'overview-layout: %s\n' "$*"; }
die() { printf 'overview-layout: %s\n' "$*" >&2; exit 1; }

for tool in git jq curl tar rsync herdr-app; do
  command -v "$tool" >/dev/null 2>&1 || die "needs $tool on PATH"
done
[ -d "$HOME_DIR" ] || die "no Herdr home at $HOME_DIR: start the Herdr app once first"

CACHE=$REPO/.cache
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
STAMP=$(date +%Y-%m-%dT%H%M%S)
BACKUP=$HOME_DIR/.overview-layout-backup/$STAMP
mkdir -p "$CACHE"

sha256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1"; else sha256sum "$1"; fi | cut -d' ' -f1; }
target() {
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) echo aarch64-apple-darwin ;;
    Darwin-x86_64) echo x86_64-apple-darwin ;;
    Linux-x86_64) echo x86_64-unknown-linux-gnu ;;
    Linux-aarch64|Linux-arm64) echo aarch64-unknown-linux-gnu ;;
    *) die "gitview has no prebuilt release for $(uname -s) $(uname -m)" ;;
  esac
}
# Herdr writes these into mod folders itself; gitview's bin/ and config.json are per machine.
sync_mod() { rsync -a --delete --exclude jsconfig.json --exclude '*.d.ts' --exclude .DS_Store "$1/" "$2/"; }
differs() { [ -e "$2" ] && ! diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$1" "$2" >/dev/null 2>&1; }
backup() {
  mkdir -p "$BACKUP"
  cp -R "$1" "$BACKUP/"
  say "backed up $(basename "$1") to $BACKUP"
}

# gitview's config.json: its binary, herdr-app, and hc.
write_config() {
  jq -n --arg bin "$2" --arg app "$(command -v herdr-app)" --arg hc "$(command -v hc || echo hc)" \
    '{bin: $bin, herdr_app: $app, hc: $hc}' > "$1/config.json"
}

# A repo at one commit, fetched once: .cache/<owner>_<repo>@<commit>.
fetch_commit() {
  url=$1 commit=$2
  dir=$CACHE/$(echo "$url" | sed 's|https://github.com/||; s|/|_|')@$commit
  if [ ! -d "$dir/.git" ] || ! git -C "$dir" cat-file -e "$commit^{commit}" 2>/dev/null; then
    rm -rf "$dir"; mkdir -p "$dir"
    git -C "$dir" init --quiet
    git -C "$dir" fetch --quiet --depth 1 "$url" "$commit"
    git -C "$dir" -c advice.detachedHead=false checkout --quiet FETCH_HEAD
  fi
  echo "$dir"
}

# A release bundle, downloaded once and checked against its SHA-256: .cache/<file minus .tar.gz>.
fetch_release() {
  url=$(echo "$1" | sed "s/{target}/$(target)/")
  file=$CACHE/$(basename "$url")
  dir=${file%.tar.gz}
  if [ ! -d "$dir" ]; then
    curl -fsSL "$url" -o "$file.part"
    curl -fsSL "$url.sha256" -o "$file.sha256"
    [ "$(sha256 "$file.part")" = "$(cut -d' ' -f1 "$file.sha256")" ] || die "$(basename "$url") does not match its SHA-256"
    mv "$file.part" "$file"
    mkdir -p "$dir"
    tar -xzf "$file" -C "$dir"
  fi
  find "$dir" -mindepth 1 -maxdepth 1 -type d | head -1
}

# 1. Stage and check every mod.
UPSTREAM=$(jq -r 'to_entries[] | [.key, (.value.repo // "-"), (.value.commit // "-"), (.value.release // "-"), .value.path, (.value.patch // "-"), (.value.binary // "-")] | @tsv' "$REPO/upstream.lock.json")
echo "$UPSTREAM" | while IFS="$(printf '\t')" read -r mod repo commit release path patch binary; do
  if [ "$release" != "-" ]; then src=$(fetch_release "$release"); else src=$(fetch_commit "$repo" "$commit"); fi
  [ -d "$src/$path" ] || die "$mod: no $path in its pinned upstream"
  mkdir -p "$STAGE/$mod"
  sync_mod "$src/$path" "$STAGE/$mod"
  if [ "$patch" != "-" ]; then
    (cd "$STAGE" && git apply -p1 --whitespace=nowarn "$REPO/$patch") || die "$mod: $patch no longer applies; RECIPE.md says what it changes, so it can be redone by hand"
  fi
  if [ "$binary" != "-" ]; then
    mkdir -p "$STAGE/$mod/bin"
    cp "$src/$binary" "$STAGE/$mod/bin/"
    # The staged copy runs its own binary for the check; the home's copy gets its own path.
    write_config "$STAGE/$mod" "$STAGE/$mod/bin/$(basename "$binary")"
  fi
done
# herdr-app check loads a mod in a separate checker process under a time budget. Two ways it
# fails that say nothing about the mod: a big one (wingman's prism.js) runs out of the budget
# on a busy machine, and the checker process doesn't start within 30 s ("isolated checker
# failed"). Both pass on a later try, so: up to 5 tries, 5 s apart; the last failure is shown.
# A mod that fails for its own reasons fails every try.
check_mod() {
  n=0
  while [ $n -lt 5 ]; do
    out=$(herdr-app check "$1" 2>&1) && return 0
    n=$((n + 1))
    [ $n -lt 5 ] && sleep 5
  done
  printf '%s\n' "$out" >&2
  case $out in *"isolated checker failed"*) return 2 ;; esac
  return 1
}
if [ -n "$SKIP_CHECK" ]; then
  say "skipping herdr-app check (--skip-check)"
else
  for dir in "$STAGE"/* "$REPO"/mods/*; do
    status=0; check_mod "$dir" || status=$?
    [ $status -eq 2 ] && die "herdr-app check's checker process won't start on this machine right now; nothing installed. Try again later, or pass --skip-check"
    [ $status -eq 0 ] || die "$(basename "$dir") fails herdr-app check; nothing installed"
  done
  say "checked $(ls "$STAGE" | wc -l | tr -d ' ') upstream mods and $(ls "$REPO/mods" | wc -l | tr -d ' ') of ours"
fi

# 2. Mods into the home.
mkdir -p "$HOME_DIR/mods"
for staged in "$STAGE"/*; do
  mod=$(basename "$staged") dest=$HOME_DIR/mods/$mod
  [ -L "$dest" ] && die "$dest is a link; remove it to let the pinned $mod in"
  [ ! -f "$staged/config.json" ] || write_config "$staged" "$dest/bin/$(ls "$staged/bin")"
  if differs "$staged" "$dest"; then backup "$dest"; fi
  mkdir -p "$dest"
  sync_mod "$staged" "$dest"
done
for src in "$REPO"/mods/*; do
  mod=$(basename "$src") dest=$HOME_DIR/mods/$mod
  if [ -n "$COPY" ]; then
    if [ -L "$dest" ]; then rm "$dest"; fi
    if differs "$src" "$dest"; then backup "$dest"; fi
    mkdir -p "$dest"
    sync_mod "$src" "$dest"
  elif [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
    :
  else
    if [ -e "$dest" ]; then backup "$dest"; rm -rf "$dest"; fi
    ln -s "$src" "$dest"
    say "linked mods/$mod to this repo"
  fi
done

# 3. Layout, keys, data folder, space-log.
mkdir -p "$HOME_DIR/layouts" "$HOME_DIR/data/overview-layout"
layout=$HOME_DIR/layouts/overview-layout.json
if [ ! -e "$layout" ] || [ -n "$UPDATE_LAYOUT" ]; then
  if [ -e "$layout" ] && ! cmp -s "$REPO/layouts/overview-layout.json" "$layout"; then backup "$layout"; fi
  cp "$REPO/layouts/overview-layout.json" "$layout"
  say "layout: overview-layout (switch to it with: herdr-app do layout.switch --name overview-layout)"
elif ! cmp -s "$REPO/layouts/overview-layout.json" "$layout"; then
  say "layout: kept yours (it differs from the repo's; --update-layout replaces it)"
fi

keys=$HOME_DIR/keys.json
[ -e "$keys" ] || echo '{"global":{}}' > "$keys"
taken=$(jq -r --slurpfile ours "$REPO/keys.json" '($ours[0].global | to_entries[]) as $k
  | select(.global[$k.key] != null and .global[$k.key] != $k.value) | "\($k.key) is \(.global[$k.key]|tostring)"' "$keys")
if [ -n "$taken" ] && [ -z "$FORCE_KEYS" ]; then
  echo "$taken" | while read -r line; do say "key kept: $line (--force-keys binds it to this layout)"; done
fi
jq --slurpfile ours "$REPO/keys.json" --arg force "$FORCE_KEYS" '
  .global = (reduce ($ours[0].global | to_entries[]) as $k (.global // {};
    if .[$k.key] == null or $force != "" then .[$k.key] = $k.value else . end))' "$keys" > "$STAGE/keys.json"
if ! cmp -s "$STAGE/keys.json" "$keys"; then cp "$STAGE/keys.json" "$keys"; say "keys: added this layout's keys"; fi

mkdir -p "$BIN_DIR"
chmod +x "$HOME_DIR/mods/space-log/bin/space-log"
if [ "$(readlink "$BIN_DIR/space-log" 2>/dev/null)" != "$HOME_DIR/mods/space-log/bin/space-log" ]; then
  ln -sfn "$HOME_DIR/mods/space-log/bin/space-log" "$BIN_DIR/space-log"
  say "linked $BIN_DIR/space-log"
fi
command -v lazygit >/dev/null 2>&1 || say "note: ⌘G opens lazygit, which isn't installed (brew install lazygit)"
command -v gh >/dev/null 2>&1 || say "note: pull request tracking (the Waiting on others lane, review alerts) needs gh, logged in (brew install gh; gh auth login)"

# 4. Agent settings: checked, never changed.
claude=$HOME/.claude/settings.json
has() { [ -f "$1" ] && jq -e --arg s "$2" '[.. | strings | select(contains($s))] | length > 0' "$1" >/dev/null 2>&1; }
missing=
# The hook commands end in "<mode> # herdr-wingman-hook" (hooks/claude-settings.hooks.json).
has "$claude" "post # herdr-wingman-hook" || missing="$missing Wingman PostToolUse,"
has "$claude" "pre # herdr-wingman-hook" || missing="$missing Wingman PreToolUse (Devin),"
has "$claude" "prompt # herdr-wingman-hook" || missing="$missing Wingman UserPromptSubmit,"
has "$claude" "space-log/bin/space-log" || missing="$missing space-log SessionStart,"
if [ -n "$missing" ]; then
  say "Claude Code settings lack:${missing%,}. Merge them from hooks/claude-settings.hooks.json into $claude (Devin CLI reads the same file)."
  [ "$HOME_DIR" = "$HOME/.config/herdr-app" ] ||
    say "those hook commands name \$HOME/.config/herdr-app: write $HOME_DIR in its place"
fi
has "$claude" "Bash(space-log" || say "Claude Code: add \"Bash(space-log *)\" to permissions.allow in $claude, or approve space-log once per session"
has "$HOME/.config/devin/config.json" "Exec(space-log)" || say "Devin CLI: add \"Exec(space-log)\" to permissions.allow in ~/.config/devin/config.json, or approve it once per session"
say "done"
