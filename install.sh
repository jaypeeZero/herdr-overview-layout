#!/bin/sh
# Installs the Overview layout into the Herdr desktop app. Run it again to update; a run
# that has nothing to change changes nothing. A mod folder holding a version this layout
# shipped is updated freely. One with edits made after this layout placed it, or one this
# layout never shipped, is the person's, and so is a layout file or space-log command it
# did not place: never changed unless --replace or --update-layout names it.
#
#   ./install.sh [--home DIR] [--bin-dir DIR] [--link] [--replace MOD]... [--update-layout] [--skip-check]
#   ./install.sh --uninstall [--home DIR] [--yes]
#
#   --home DIR        the Herdr app home (default: $HERDR_APP_HOME, else ~/.config/herdr-app)
#   --bin-dir DIR     where the space-log command is linked (default: ~/.local/bin)
#   --link            link this repo's own mods instead of copying them (so an edit here
#                     is live in Herdr at once)
#   --replace MOD     move the person's mods/MOD into the backup folder so this layout's
#                     mod can take its place (repeatable)
#   --update-layout   replace layouts/overview-layout.json even if it is already there
#   --uninstall       remove everything the manifest records and restore what --replace
#                     or --update-layout moved aside
#   --yes             with --uninstall: remove without asking
#   --skip-check      install without running herdr-app check (for when its checker process
#                     won't start; Herdr still reports a broken mod in `herdr-app status`)
#
# What it does:
#   1. stops unless herdr-app is 0.1.16 or later (a version it cannot read is noted and
#      the install goes on), then fetches each upstream mod at the commit or release
#      upstream.lock.json pins (cached in .cache/), applies our patch to it (patches/),
#      and stages every mod
#   2. stops without changing the home when a mod folder is the person's: its files
#      differ from the fingerprint the manifest
#      (<Herdr home>/data/overview-layout/manifest.json) recorded, or, unrecorded, from
#      every version this repo's git history shipped; or when the space-log path holds a
#      file, a folder, or a link that is not this layout's
#   3. checks every mod with `herdr-app check`, before anything in the Herdr home
#      changes
#   4. places the mods, recording each in the manifest; a --replace'd mod waits in
#      <Herdr home>/.overview-layout-backup/<time>/
#   5. places the layout file and the space-log link, and binds the
#      layout:overview-layout keys section unless the person already has one, which is
#      kept and not recorded
#   6. checks, without changing them, that Claude Code's and Devin's settings carry the
#      hooks and the allow rule this layout uses, and prints what is missing
set -eu

REPO=$(cd "$(dirname "$0")" && pwd)
HOME_DIR=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
BIN_DIR=$HOME/.local/bin
LINK= UPDATE_LAYOUT= SKIP_CHECK= REPLACES= UNINSTALL= YES= DATA_CREATED=
usage_die() { printf 'install: %s needs %s\n' "$1" "$2" >&2; exit 2; }
while [ $# -gt 0 ]; do
  case $1 in
    --skip-check) SKIP_CHECK=1 ;;
    --home) [ $# -ge 2 ] || usage_die "$1" "a directory"; HOME_DIR=$2; shift ;;
    --bin-dir) [ $# -ge 2 ] || usage_die "$1" "a directory"; BIN_DIR=$2; shift ;;
    --link) LINK=1 ;;
    --update-layout) UPDATE_LAYOUT=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --yes) YES=1 ;;
    --replace) [ $# -ge 2 ] || usage_die "$1" "a mod name"; REPLACES="$REPLACES $2"; shift ;;
    -h|--help) sed -n '2,42p' "$0"; exit 0 ;;
    *) echo "install: unknown argument $1" >&2; exit 2 ;;
  esac
  shift
done
[ "$HOME_DIR" = / ] || HOME_DIR=${HOME_DIR%/}
[ "$BIN_DIR" = / ] || BIN_DIR=${BIN_DIR%/}
# A relative --home or --bin-dir is made absolute, so the recorded backup paths and
# the space-log link target resolve from any folder.
case $HOME_DIR in ""|/*) ;; *) HOME_DIR=$PWD/$HOME_DIR ;; esac
case $BIN_DIR in ""|/*) ;; *) BIN_DIR=$PWD/$BIN_DIR ;; esac

say() { printf 'overview-layout: %s\n' "$*"; }
die() { printf 'overview-layout: %s\n' "$*" >&2; exit 1; }

# The manifest records every name an install placed; install and uninstall also share
# the keys section name, the hook markers, and the settings paths.
DATA_DIR=$HOME_DIR/data/overview-layout
MANIFEST=$DATA_DIR/manifest.json
KEYS_SECTION='layout:overview-layout'
LAYOUT=$HOME_DIR/layouts/overview-layout.json
KEYS=$HOME_DIR/keys.json
BIN_TARGET=$HOME_DIR/mods/space-log/bin/space-log
BACKUP_ROOT=$HOME_DIR/.overview-layout-backup
# The match is a prefix so a rule written with a colon (Bash(space-log:*)) counts too.
CLAUDE_ALLOW_RULE='Bash(space-log *)'
CLAUDE_ALLOW_MATCH='Bash(space-log'
DEVIN_ALLOW_RULE='Exec(space-log)'
manifest() {
  if [ -f "$MANIFEST" ]; then cat "$MANIFEST"
  else jq -n '{version:1,mods:{},layout:{placed:false,replaced:null},keys:null,bin:null,data_created:false}'
  fi
}
mf_write() {
  mkdir -p "$DATA_DIR"
  tmpmf=$MANIFEST.tmp.$$
  printf '%s\n' "$1" > "$tmpmf"
  mv "$tmpmf" "$MANIFEST"
}
placed_mod() { manifest | jq -e --arg m "$1" '.mods[$m] != null' >/dev/null; }
exists() { [ -e "$1" ] || [ -L "$1" ]; }
points_at_command() { [ -L "$1" ] && [ "$(readlink "$1")" = "$BIN_TARGET" ]; }
bin_recorded() { manifest | jq -e --arg b "$1" '.bin == $b' >/dev/null; }
keys_unrecorded() { manifest | jq -e '.keys == null' >/dev/null; }
keys_section_current() { jq -e --arg s "$KEYS_SECTION" --slurpfile ours "$REPO/keys.json" '.[$s] == $ours[0][$s]' "$KEYS" >/dev/null 2>&1; }
keys_usable() { jq -e 'type == "object"' "$KEYS" >/dev/null 2>&1; }
in_list() { case " $1 " in *" $2 "*) return 0 ;; esac; return 1; }
# An existing manifest must be a JSON object whose .mods is an object; a truncated,
# empty, or other-shaped file stops both paths before anything is touched.
require_usable_manifest() {
  [ -f "$MANIFEST" ] || return 0
  jq -e '(type == "object") and ((.mods | type) == "object")' "$MANIFEST" >/dev/null 2>&1 ||
    die "the manifest $MANIFEST is not a usable manifest; fix or remove it and rerun"
}
# A manifest mod name that is not a plain folder name is never turned into a path.
unsafe_mod_name() { case $1 in ""|.|..|*/*) return 0 ;; esac; return 1; }
# Removes the link at $1 only while it points at this layout's command; a link that
# points elsewhere, or a real file, stays, and the function returns 1.
remove_placed_link() {
  points_at_command "$1" || return 1
  rm "$1"
}

# A hook entry in Claude Code's or Devin's settings counts as present either way.
claude=$HOME/.claude/settings.json
devin=$HOME/.config/devin/config.json
has() { [ -f "$1" ] && jq -e --arg s "$2" '[.. | strings | select(contains($s))] | length > 0' "$1" >/dev/null 2>&1; }
# The wingman hook commands end in "<mode> # herdr-wingman-hook"; the two space-log hook
# commands share a path, so each is matched by its mode (hooks/claude-settings.hooks.json).
HOOK_MARKERS='Wingman PostToolUse|post # herdr-wingman-hook
Wingman PreToolUse|pre # herdr-wingman-hook
Wingman UserPromptSubmit|prompt # herdr-wingman-hook
space-log SessionStart|sh "$f" hook
space-log UserPromptSubmit|sh "$f" remind'
# The agent-dispatch hooks (hooks/agent-dispatch.hooks.json) are optional: never
# reported missing, but named on uninstall, both by their command's path.
OPTIONAL_HOOK_MARKERS='agent-dispatch SessionStart and PreToolUse|overview/bin/agent-dispatch'

if [ -n "$UNINSTALL" ]; then
  [ -f "$MANIFEST" ] || { say "nothing installed"; exit 0; }
  command -v jq >/dev/null 2>&1 || die "needs jq on PATH"
  require_usable_manifest
  uninstall_tmp=$(mktemp -d)
  trap 'rm -rf "$uninstall_tmp"' EXIT
  manifest_text=$(manifest)

  # Removal edits the person's home, so it says what goes and asks first; --yes is
  # for a caller that has already asked.
  say "this removes from $HOME_DIR:"
  mod_list=$(echo "$manifest_text" | jq -r '.mods | keys[]' | while IFS= read -r m; do
    unsafe_mod_name "$m" || printf '%s ' "$m"
  done)
  say "  mods: ${mod_list% }"
  if [ "$(echo "$manifest_text" | jq -r '.layout.placed')" = true ]; then
    say "  layouts/overview-layout.json"
  fi
  if [ "$(echo "$manifest_text" | jq -r '.keys != null')" = true ]; then
    say "  the $KEYS_SECTION section of keys.json"
  fi
  recorded_bin=$(echo "$manifest_text" | jq -r '.bin // empty')
  if [ -n "$recorded_bin" ]; then
    say "  $recorded_bin"
  fi
  say "an edit you made to one of these mods is lost; what --replace or --update-layout moved aside comes back"
  if [ -z "$YES" ]; then
    printf 'overview-layout: remove them? [y/N] '
    read -r answer || answer=
    case $answer in
      y|Y|yes|YES) ;;
      *) say "nothing removed (pass --yes to remove without this question)"; exit 1 ;;
    esac
  fi

  # Switch the app off this layout before its files are removed, so it does not
  # show missing mods.
  if command -v herdr-app >/dev/null 2>&1; then
    cur=$(HERDR_APP_HOME=$HOME_DIR herdr-app status 2>/dev/null | jq -r '.layout // empty' 2>/dev/null || true)
    if [ "$cur" = "overview-layout" ]; then
      HERDR_APP_HOME=$HOME_DIR herdr-app do layout.switch --name main ||
        die "could not switch the app to main; nothing removed"
      say "switched the app to main"
    fi
  else
    say "note: herdr-app is not on PATH; if the app shows overview-layout, switch it to main yourself"
  fi

  echo "$manifest_text" | jq -r '.mods | to_entries[] | "\(.key)\t\(.value.replaced // "")"' > "$uninstall_tmp/mods"
  while IFS="$(printf '\t')" read -r mod backup_path; do
    if unsafe_mod_name "$mod"; then
      say "note: skipping the unsafe mod name $mod in the manifest"
      continue
    fi
    rm -rf "$HOME_DIR/mods/$mod"
    if [ -n "$backup_path" ]; then
      if exists "$backup_path"; then
        cp -R "$backup_path" "$HOME_DIR/mods/"
        say "restored mods/$mod from the backup folder"
      else
        say "note: the backup for mods/$mod is gone ($backup_path)"
      fi
    fi
  done < "$uninstall_tmp/mods"

  if [ "$(echo "$manifest_text" | jq -r '.layout.placed')" = true ]; then
    backup_path=$(echo "$manifest_text" | jq -r '.layout.replaced // empty')
    rm -f "$LAYOUT"
    if [ -n "$backup_path" ]; then
      if [ -f "$backup_path" ]; then cp "$backup_path" "$LAYOUT"; say "restored your layout from the backup folder"
      else say "note: the backup for the layout is gone ($backup_path)"; fi
    fi
  fi

  if [ "$(echo "$manifest_text" | jq -r '.keys != null')" = true ]; then
    if [ -s "$KEYS" ] && keys_usable; then
      jq --arg s "$KEYS_SECTION" 'del(.[$s])' "$KEYS" > "$uninstall_tmp/keys.json"
      cp "$uninstall_tmp/keys.json" "$KEYS"
    else
      say "note: $KEYS is not a JSON object; remove its $KEYS_SECTION section yourself"
    fi
  fi

  remove_placed_link "$(echo "$manifest_text" | jq -r '.bin // empty')" || true

  rm -rf "$DATA_DIR"
  # A data/ folder this layout's install created goes away too, but only while it
  # is empty; rmdir leaves one anything else wrote into.
  if [ "$(echo "$manifest_text" | jq -r '.data_created')" = true ]; then
    rmdir "$HOME_DIR/data" 2>/dev/null || true
  fi
  say "removed this layout's files"
  echo "$manifest_text" | jq -r '.mods | keys[]' | while IFS= read -r mod; do
    if unsafe_mod_name "$mod"; then continue; fi
    for d in "$HOME_DIR/data/$mod" "$HOME_DIR/data/$mod"-*; do
      [ -d "$d" ] && printf '%s\n' "$d" || true
    done
  done | sort -u | while IFS= read -r d; do say "kept $d"; done
  [ -d "$BACKUP_ROOT" ] && say "kept $BACKUP_ROOT (your backed-up files are in it)"

  present=$( { printf '%s\n%s\n' "$HOOK_MARKERS" "$OPTIONAL_HOOK_MARKERS" | while IFS='|' read -r name marker; do
      has "$claude" "$marker" && printf '%s (%s)\n' "$name" "$claude" || true
      has "$devin" "$marker" && printf '%s (%s)\n' "$name" "$devin" || true
    done
    has "$claude" "$CLAUDE_ALLOW_MATCH" && printf 'space-log allow rule (%s)\n' "$claude" || true
    has "$devin" "$DEVIN_ALLOW_RULE" && printf 'space-log allow rule (%s)\n' "$devin" || true; } )
  if [ -n "$present" ]; then
    say "agent settings still have this layout's entries:"
    echo "$present" | while read -r l; do say "  $l"; done
    say "remove them to finish"
  fi
  exit 0
fi

for tool in git jq curl tar rsync herdr-app; do
  command -v "$tool" >/dev/null 2>&1 || die "needs $tool on PATH"
done
[ -d "$HOME_DIR" ] || die "no Herdr home at $HOME_DIR: start the Herdr app once first"
require_usable_manifest
[ -d "$HOME_DIR/data" ] || DATA_CREATED=1

version_lt() { # dotted a.b.c compare: $1 older than $2
  a=$(echo "$1" | cut -d. -f1); b=$(echo "$1" | cut -d. -f2); c=$(echo "$1" | cut -d. -f3)
  d=$(echo "$2" | cut -d. -f1); e=$(echo "$2" | cut -d. -f2); f=$(echo "$2" | cut -d. -f3)
  [ "${a:-0}" -lt "$d" ] && return 0
  [ "${a:-0}" -gt "$d" ] && return 1
  [ "${b:-0}" -lt "$e" ] && return 0
  [ "${b:-0}" -gt "$e" ] && return 1
  [ "${c:-0}" -lt "$f" ]
}
ver=$(herdr-app --version 2>/dev/null | sed -n 's/^herdr-app \([0-9][0-9.]*\).*/\1/p')
if [ -z "$ver" ]; then
  say "note: could not read the herdr-app version; continuing"
elif version_lt "$ver" 0.1.16; then
  die "needs herdr-app 0.1.16 or later (found $ver)"
fi

CACHE=$REPO/.cache
STAGE=$(mktemp -d)
# Scratch for earlier versions of this layout's mods and each mod's state this run.
PAST=$(mktemp -d)
trap 'rm -rf "$STAGE" "$PAST"' EXIT
STAMP=$(date +%Y-%m-%dT%H%M%S)
BACKUP=$BACKUP_ROOT/$STAMP
mkdir -p "$CACHE"

sha256() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$@"; else sha256sum "$@"; fi | cut -d' ' -f1; }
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
differs() { exists "$2" && ! diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$1" "$2" >/dev/null 2>&1; }
# One hash of a mod folder as this layout placed it: each file's path and content,
# leaving out what Herdr writes itself and gitview's per-machine config.json, which
# a rerun rewrites when herdr-app or hc moves.
per_machine() { if [ -f "$STAGE/$1/config.json" ]; then echo config.json; fi; }
fingerprint() { # $1 mod folder, $2 mod name
  fp_skip=$(per_machine "$2")
  if command -v shasum >/dev/null 2>&1; then fp_hash='shasum -a 256'; else fp_hash=sha256sum; fi
  # One hasher call for the whole folder: a call per file costs seconds on a big mod.
  (cd "$1" && find . -type f ! -name jsconfig.json ! -name '*.d.ts' ! -name .DS_Store ! -path "./${fp_skip:-.}" -print0 |
    LC_ALL=C sort -z | xargs -0 $fp_hash) | sha256
}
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
  # Each step returns on failure itself: callers run this where set -e is off.
  if [ ! -d "$dir/.git" ] || ! git -C "$dir" cat-file -e "$commit^{commit}" 2>/dev/null; then
    rm -rf "$dir"; mkdir -p "$dir" || return 1
    git -C "$dir" init --quiet || return 1
    git -C "$dir" fetch --quiet --depth 1 "$url" "$commit" || return 1
    git -C "$dir" -c advice.detachedHead=false checkout --quiet FETCH_HEAD || return 1
  fi
  echo "$dir"
}

# A release bundle, downloaded once and checked against its SHA-256: .cache/<file minus .tar.gz>.
fetch_release() {
  url=$(echo "$1" | sed "s/{target}/$(target)/")
  file=$CACHE/$(basename "$url")
  dir=${file%.tar.gz}
  # Each step returns on failure itself: callers run this where set -e is off.
  if [ ! -d "$dir" ]; then
    curl -fsSL "$url" -o "$file.part" || return 1
    curl -fsSL "$url.sha256" -o "$file.sha256" || return 1
    [ "$(sha256 "$file.part")" = "$(cut -d' ' -f1 "$file.sha256")" ] || die "$(basename "$url") does not match its SHA-256"
    mv "$file.part" "$file" || return 1
    mkdir -p "$dir" || return 1
    tar -xzf "$file" -C "$dir" || { rm -rf "$dir"; return 1; }
  fi
  find "$dir" -mindepth 1 -maxdepth 1 -type d | head -1
}

# 1. Stage every mod.
lock_lines() { jq -r 'to_entries[] | [.key, (.value.repo // "-"), (.value.commit // "-"), (.value.release // "-"), .value.path, (.value.patch // "-"), (.value.binary // "-")] | @tsv' "$1"; }
# Stages one upstream mod from a lock line (key, repo, commit, release, path, patch,
# binary; tab-separated) into $2/<key>, reading the line's patch file from under $3,
# with config.json naming the binary under $4. Returns 1 when the pinned upstream has
# no such path, 2 when the patch does not apply, 3 when fetching or copying fails.
stage_upstream() {
  IFS="$(printf '\t')" read -r us_mod us_repo us_commit us_release us_path us_patch us_binary <<EOF
$1
EOF
  if [ "$us_release" != "-" ]; then us_src=$(fetch_release "$us_release") || return 3
  else us_src=$(fetch_commit "$us_repo" "$us_commit") || return 3; fi
  [ -d "$us_src/$us_path" ] || return 1
  mkdir -p "$2/$us_mod" || return 3
  sync_mod "$us_src/$us_path" "$2/$us_mod" || return 3
  if [ "$us_patch" != "-" ]; then
    (cd "$2" && git apply -p1 --whitespace=nowarn "$3/$us_patch") || return 2
  fi
  if [ "$us_binary" != "-" ]; then
    mkdir -p "$2/$us_mod/bin" || return 3
    cp "$us_src/$us_binary" "$2/$us_mod/bin/" || return 3
    write_config "$2/$us_mod" "$4/$us_mod/bin/$(basename "$us_binary")" || return 3
  fi
}
# gitview reads config.json when it runs, not under `herdr-app check`; the taken scan
# rewrites it with the home's path.
lock_lines "$REPO/upstream.lock.json" | while IFS= read -r line; do
  status=0; stage_upstream "$line" "$STAGE" "$REPO" "$STAGE" || status=$?
  mod=$(printf '%s\n' "$line" | cut -f1)
  case $status in
    0) ;;
    1) die "$mod: no $(printf '%s\n' "$line" | cut -f5) in its pinned upstream" ;;
    2) die "$mod: $(printf '%s\n' "$line" | cut -f6) no longer applies; RECIPE.md says what it changes, so it can be redone by hand" ;;
    *) exit 1 ;;
  esac
done

# 2. What this run may change. A mod folder holds one of:
#   this layout's mod, as some version of this layout shipped it: updated freely
#   a mod with edits made after this layout placed it, or one this layout never
#   shipped: the person's, and it stops the install unless --replace names it
recorded_placed() { manifest | jq -r --arg m "$1" '.mods[$m] | if . == null or (has("placed") | not) then "" else (.placed // "null") end'; }
recorded_mode() { manifest | jq -r --arg m "$1" '.mods[$m].mode // ""'; }
recorded_replaced() { manifest | jq -r --arg m "$1" '.mods[$m].replaced // ""'; }
# This repo's own history only, not that of a checkout a copy of it sits inside.
has_history() { [ "$(git -C "$REPO" rev-parse --show-toplevel 2>/dev/null)" = "$(cd "$REPO" && pwd -P)" ]; }

# Whether folder $2 holds mod $1 as an earlier commit of this repo shipped it: an own
# mod as that commit had it, an upstream mod as that commit's upstream.lock.json and
# patch staged it. A copy of this repo without git history knows no earlier versions.
shipped_before() {
  has_history || return 1
  if [ -d "$REPO/mods/$1" ]; then
    for sb_commit in $(git -C "$REPO" log --format=%H -- "mods/$1"); do
      sb_dir=$PAST/own-$sb_commit
      if [ ! -d "$sb_dir/mods/$1" ]; then
        mkdir -p "$sb_dir"
        git -C "$REPO" archive "$sb_commit" "mods/$1" 2>/dev/null | tar -x -C "$sb_dir" 2>/dev/null || continue
      fi
      [ -d "$sb_dir/mods/$1" ] && ! differs "$sb_dir/mods/$1" "$2" && return 0
    done
    return 1
  fi
  for sb_commit in $(git -C "$REPO" log --format=%H -- upstream.lock.json patches); do
    sb_dir=$PAST/upstream-$sb_commit
    if [ ! -d "$sb_dir/$1" ]; then
      mkdir -p "$sb_dir/repo"
      git -C "$REPO" show "$sb_commit:upstream.lock.json" > "$sb_dir/repo/upstream.lock.json" 2>/dev/null || continue
      sb_line=$(lock_lines "$sb_dir/repo/upstream.lock.json" | awk -F '\t' -v m="$1" '$1 == m')
      [ -n "$sb_line" ] || continue
      sb_patch=$(printf '%s\n' "$sb_line" | cut -f6)
      if [ "$sb_patch" != "-" ]; then
        mkdir -p "$sb_dir/repo/$(dirname "$sb_patch")"
        git -C "$REPO" show "$sb_commit:$sb_patch" > "$sb_dir/repo/$sb_patch" 2>/dev/null || continue
      fi
      stage_upstream "$sb_line" "$sb_dir" "$sb_dir/repo" "$HOME_DIR/mods" 2>/dev/null || continue
    fi
    ! differs "$sb_dir/$1" "$2" && return 0
  done
  return 1
}

# The state of mod $1's folder in the home against this run's source folder $2:
#   absent    nothing there
#   current   the same as this run's
#   ours      this layout's: what the manifest says it placed, a placement a failed
#             run left half done, a --link install's link, or an earlier version
#   edited    placed by this layout and changed since
#   foreign   a mod this layout never shipped
mod_state() {
  ms_dest=$HOME_DIR/mods/$1
  exists "$ms_dest" || { echo absent; return; }
  differs "$2" "$ms_dest" || { echo current; return; }
  ms_placed=$(recorded_placed "$1")
  case $ms_placed in
    pending) echo ours; return ;;
    null) if [ "$(recorded_mode "$1")" = link ] && [ -L "$ms_dest" ]; then echo ours; return; fi ;;
    "") ;;
    *) if [ "$(fingerprint "$ms_dest" "$1")" = "$ms_placed" ]; then echo ours; else echo edited; fi; return ;;
  esac
  if shipped_before "$1" "$ms_dest"; then echo ours
  elif placed_mod "$1"; then echo edited
  else echo foreign
  fi
}

TAKEN=
taken_mod() { # $1 source dir, $2 dest; appends <state>:<name> to TAKEN when the name is taken
  tm_mod=$(basename "$2")
  tm_state=$(mod_state "$tm_mod" "$1")
  printf '%s\n' "$tm_state" > "$PAST/state-$tm_mod"
  case $tm_state in
    edited|foreign) in_list "$REPLACES" "$tm_mod" || TAKEN="$TAKEN
$tm_state:$tm_mod" ;;
  esac
}
for staged in "$STAGE"/*; do
  mod=$(basename "$staged") dest=$HOME_DIR/mods/$mod
  [ ! -f "$staged/config.json" ] || write_config "$staged" "$dest/bin/$(ls "$staged/bin")"
  taken_mod "$staged" "$dest"
done
for src in "$REPO"/mods/*; do
  taken_mod "$src" "$HOME_DIR/mods/$(basename "$src")"
done
binlink=$BIN_DIR/space-log
# A file or folder where the link goes is always taken. A link counts as this
# layout's while it points at the layout's command or the manifest recorded it.
if exists "$binlink"; then
  link_ours=
  if [ -L "$binlink" ]; then
    if points_at_command "$binlink"; then link_ours=1
    elif bin_recorded "$binlink"; then link_ours=1
    fi
  fi
  [ -n "$link_ours" ] || TAKEN="$TAKEN
bin:$binlink"
fi
if [ -n "$TAKEN" ]; then
  printf '%s\n' "$TAKEN" | while IFS= read -r t; do
    case $t in
      foreign:*) say "taken: mods/${t#foreign:} is not this layout's (--replace ${t#foreign:} puts it aside in the backup folder)" ;;
      edited:*) say "taken: mods/${t#edited:} has edits made after this layout placed it (--replace ${t#edited:} puts them aside in the backup folder)" ;;
      bin:*) say "taken: ${t#bin:} is not this layout's (choose a different --bin-dir or move it)" ;;
    esac
  done
  die "the names above are taken; nothing changed"
fi

# 3. herdr-app check loads a mod in a separate checker process under a time budget. Two
# ways it fails that say nothing about the mod: a big one (wingman's prism.js) runs out
# of the budget on a busy machine, and the checker process doesn't start within 30 s
# ("isolated checker failed"). Both pass on a later try, so: up to 5 tries, 5 s apart;
# the last failure is shown. A mod that fails for its own reasons fails every try.
check_mod() {
  n=0
  while [ $n -lt 5 ]; do
    out=$(herdr-app check "$1" 2>&1) && return 0
    n=$((n + 1))
    say "$(basename "$1"): check try $n of 5 failed"
    [ $n -lt 5 ] && sleep 5
  done
  printf '%s\n' "$out" >&2
  case $out in *"isolated checker failed"*) return 2 ;; esac
  return 1
}
if [ -n "$SKIP_CHECK" ]; then
  say "skipping herdr-app check (--skip-check)"
else
  n_upstream=$(ls "$STAGE" | wc -l | tr -d ' ')
  n_own=$(ls "$REPO/mods" | wc -l | tr -d ' ')
  total=$((n_upstream + n_own))
  i=0
  for dir in "$STAGE"/* "$REPO"/mods/*; do
    i=$((i + 1))
    say "checking $(basename "$dir") ($i of $total)"
    status=0; check_mod "$dir" || status=$?
    [ $status -eq 2 ] && die "herdr-app check's checker process won't start on this machine right now; nothing installed. Try again later, or pass --skip-check"
    [ $status -eq 0 ] || die "$(basename "$dir") fails herdr-app check; nothing installed"
  done
  say "checked $n_upstream upstream mods and $n_own of ours"
fi

# 4. Mods into the home; the manifest records each one as it is placed, so a run that
# stops half-way leaves a record the next run repairs from.
mkdir -p "$HOME_DIR/mods"
# Remember whether data/ is this run's creation, so --uninstall can remove it when
# nothing else uses it; a rerun finds data/ already there and leaves the record alone.
if [ -n "$DATA_CREATED" ]; then mf_write "$(manifest | jq '.data_created = true')"; fi
# A mod's record: how it was placed, the person's mod it replaced (put back by
# --uninstall), and what was placed: a fingerprint, "pending" while placing (a run
# that fails part way leaves it, and the next run finishes the job), or null for a
# link into this repo.
record_mod() { # $1 mod, $2 mode, $3 replaced backup or "", $4 placed
  mf_write "$(manifest | jq --arg m "$1" --arg mode "$2" --arg r "$3" --arg p "$4" \
    '.mods[$m] = {mode:$mode, replaced:(if $r == "" then null else $r end), placed:(if $p == "null" then null else $p end)}')"
}
place_mod() { # $1 source folder, $2 non-empty to link instead of copy
  src=$1 mod=$(basename "$1") dest=$HOME_DIR/mods/$mod
  mode=copy; [ -n "$2" ] && mode=link
  state=$(cat "$PAST/state-$mod")
  replaced=$(recorded_replaced "$mod")
  # Only this layout ships its own mods, so a recorded backup holding a version of one
  # is not the person's: --uninstall removes the mod instead of bringing that back.
  if [ -n "$replaced" ] && [ -d "$REPO/mods/$mod" ] && exists "$replaced"; then
    if ! differs "$src" "$replaced" || shipped_before "$mod" "$replaced"; then replaced=; fi
  fi
  # Only reached with --replace: edits to this layout's mod are kept in the backup;
  # a mod this layout never shipped also comes back on --uninstall.
  case $state in
    edited) backup "$dest"; rm -rf "$dest" ;;
    foreign) backup "$dest"; replaced=$BACKUP/$mod; rm -rf "$dest" ;;
  esac
  record_mod "$mod" "$mode" "$replaced" pending
  if [ "$mode" = link ]; then
    if [ ! -L "$dest" ] || [ "$(readlink "$dest")" != "$src" ]; then
      rm -rf "$dest"; ln -s "$src" "$dest"; say "linked mods/$mod to this repo"
    fi
    record_mod "$mod" "$mode" "$replaced" null
  else
    if [ -L "$dest" ]; then rm "$dest"; fi
    mkdir -p "$dest"; sync_mod "$src" "$dest"
    record_mod "$mod" "$mode" "$replaced" "$(fingerprint "$dest" "$mod")"
  fi
  case $state in
    edited) say "mods/$mod: this layout's is in place; your edits are in the backup folder" ;;
    foreign) say "mods/$mod: this layout's is in place; yours is in the backup folder" ;;
  esac
}
for staged in "$STAGE"/*; do place_mod "$staged" ""; done
for src in "$REPO"/mods/*; do place_mod "$src" "$LINK"; done

# 5. Layout, keys, space-log.
if [ ! -e "$LAYOUT" ]; then
  mkdir -p "$HOME_DIR/layouts"
  cp "$REPO/layouts/overview-layout.json" "$LAYOUT"
  mf_write "$(manifest | jq 'if .layout.replaced then .layout.placed = true else .layout = {placed:true,replaced:null} end')"
  say "layout: overview-layout (switch to it with: herdr-app do layout.switch --name overview-layout)"
elif ! cmp -s "$REPO/layouts/overview-layout.json" "$LAYOUT"; then
  if [ -n "$UPDATE_LAYOUT" ]; then
    backup "$LAYOUT"
    cp "$REPO/layouts/overview-layout.json" "$LAYOUT"
    if [ "$(manifest | jq -r '.layout.placed')" = true ]; then
      say "layout: updated"
    else
      mf_write "$(manifest | jq --arg r "$BACKUP/$(basename "$LAYOUT")" '.layout = {placed:true,replaced:$r}')"
      say "layout: replaced yours (it is in the backup folder)"
    fi
  else
    say "layout: kept yours (it differs from the repo's; --update-layout replaces it)"
  fi
fi

# The keys bind only while this layout shows; global and every other section are
# never touched. A section the manifest does not record is the person's, like a
# layout file it did not place: left alone and not recorded.
if [ ! -s "$KEYS" ]; then
  say "note: no keys.json in $HOME_DIR: start Herdr once, then rerun to bind this layout's keys"
elif ! keys_usable; then
  say "note: $KEYS is not a JSON object: fix it, then rerun to bind this layout's keys"
elif keys_unrecorded \
  && jq -e --arg s "$KEYS_SECTION" 'has($s)' "$KEYS" >/dev/null 2>&1; then
  keys_section_current ||
    say "keys: kept your $KEYS_SECTION section (it differs from this layout's)"
else
  jq -r --arg s "$KEYS_SECTION" --slurpfile ours "$REPO/keys.json" '
    (.global // {}) as $g | ($ours[0][$s] | to_entries[]) as $k
    | select($g[$k.key] != null and $g[$k.key] != $k.value)
    | "\($k.key): while this layout shows, it runs \($k.value|tostring) instead of yours (\($g[$k.key]|tostring))"' "$KEYS" \
    | while read -r line; do say "key $line"; done
  if ! keys_section_current; then
    keys_unrecorded &&
      say "note: keys.json is yours from here: Herdr stops adding new default shortcuts to an edited keys file"
    jq --arg s "$KEYS_SECTION" --slurpfile ours "$REPO/keys.json" '.[$s] = $ours[0][$s]' "$KEYS" > "$STAGE/keys.json"
    cp "$STAGE/keys.json" "$KEYS"
    mf_write "$(manifest | jq --arg s "$KEYS_SECTION" '.keys = {section:$s}')"
    say "keys: bound the 5 keys while this layout shows"
  fi
fi

old_bin=$(manifest | jq -r '.bin // empty')
if [ "$old_bin" != "$binlink" ] && remove_placed_link "$old_bin"; then
  mf_write "$(manifest | jq '.bin = null')"
  say "removed $old_bin"
fi
if ! exists "$binlink"; then
  mkdir -p "$BIN_DIR"
  chmod +x "$BIN_TARGET"
  ln -s "$BIN_TARGET" "$binlink"
  mf_write "$(manifest | jq --arg b "$binlink" '.bin = $b')"
  say "linked $binlink"
elif bin_recorded "$binlink" && ! points_at_command "$binlink"; then
  chmod +x "$BIN_TARGET"
  ln -sfn "$BIN_TARGET" "$binlink"
  say "fixed $binlink"
fi
case ":$PATH:" in *":$BIN_DIR:"*|*":$BIN_DIR/:"*) ;; *) say "note: $BIN_DIR is not on PATH; agents inside Herdr cannot run space-log until it is" ;; esac
command -v lazygit >/dev/null 2>&1 || say "note: ⌘G opens lazygit, which isn't installed (brew install lazygit)"
command -v gh >/dev/null 2>&1 || say "note: pull request tracking (the Waiting on others lane, review alerts) needs gh, logged in (brew install gh; gh auth login)"

# 6. Agent settings: checked, never changed.
has_hook() { has "$claude" "$1" || has "$devin" "$1"; }
missing=$(echo "$HOOK_MARKERS" | while IFS='|' read -r name marker; do
  has_hook "$marker" || printf '%s, ' "$name"
done)
if [ -n "$missing" ]; then
  say "agent settings lack: ${missing%, }. Merge them from hooks/claude-settings.hooks.json into $claude, or into the hooks key of $devin if you use only Devin."
  [ "$HOME_DIR" = "$HOME/.config/herdr-app" ] ||
    say "those hook commands name \$HOME/.config/herdr-app: write $HOME_DIR in its place"
fi
has "$claude" "$CLAUDE_ALLOW_MATCH" || say "Claude Code: add \"$CLAUDE_ALLOW_RULE\" to permissions.allow in $claude, or approve space-log once per session"
has "$devin" "$DEVIN_ALLOW_RULE" || say "Devin CLI: add \"$DEVIN_ALLOW_RULE\" to permissions.allow in $devin, or approve it once per session"
say "done"
