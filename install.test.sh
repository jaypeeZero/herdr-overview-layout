#!/bin/sh
# Behavior tests for install.sh: installs into scratch homes and asserts what they hold.
# Run from the repo root: sh install.test.sh
set -u
REPO=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fails=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected [$3] got [$2]"; fails=$((fails + 1)); fi; }
# yes/no whether the last run's output contains a text; every output assertion goes
# through it, one check line per text.
said() { case $out in *"$1"*) echo yes ;; *) echo no ;; esac; }
# gone prints gone only when nothing is at $1, not even a dangling link; count is
# the line count of what is piped to it.
gone() { [ -e "$1" ] || [ -L "$1" ] || echo gone; }
count() { wc -l | tr -d ' '; }

# A stand-in herdr-app so no case needs the real app: it answers --version, check,
# status, and records `do` calls. run_with steers it through FAKE_* env vars; a file
# <do.log>.fail makes `do` exit 1.
fake=$tmp/fake-bin
mkdir -p "$fake"
cat > "$fake/herdr-app" <<'EOF'
#!/bin/sh
case ${1:-} in
  --version) printf 'herdr-app %s\n' "${FAKE_VERSION:-0.1.16}" ;;
  status)    [ "${FAKE_STATUS_FAIL:-0}" = 1 ] && exit 1; printf '{"layout":"%s"}\n' "${FAKE_LAYOUT:-main}" ;;
  do)        shift; [ -f "${FAKE_DO_LOG}.fail" ] && exit 1; printf '%s\n' "$*" >> "${FAKE_DO_LOG:-/dev/null}" ;;
  check)
    n=$(cat "${FAKE_CHECK_COUNT:-/dev/null}" 2>/dev/null || echo 0)
    if [ "${FAKE_CHECK_FAILS:-0}" -gt "$n" ]; then
      echo $((n + 1)) > "$FAKE_CHECK_COUNT"
      echo "check failed on purpose" >&2
      exit 1
    fi
    exit 0 ;;
  *) exit 0 ;;
esac
EOF
chmod +x "$fake/herdr-app"
# install.sh finds the stand-in first; HOME is a scratch dir so the agent-settings
# report never reads the real settings. onpath gives one bin dir that is on PATH.
onpath=$tmp/onpath-bin; mkdir -p "$onpath"
PATH="$fake:$onpath:$PATH"
export HOME="$tmp/fakehome"
unset HERDR_APP_HOME
mkdir -p "$HOME"

run_with() { # $1: one env assignment for the stand-in ("" for none), $2 home, $3 bin dir, rest: install.sh args
  e=$1 h=$2 b=$3; shift 3
  rm -f "$tmp/check.count"
  [ -n "$e" ] || e=VAR=
  out=$(env "$e" FAKE_CHECK_COUNT="$tmp/check.count" FAKE_DO_LOG="$tmp/do.log" \
        sh "$REPO/install.sh" --home "$h" --bin-dir "$b" "$@" 2>&1); rc=$?
}
run_install() { run_with "" "$@"; }

listing() { # every dir, plus every file's hash and every link's target
  { (cd "$1" && find . -type d | sort)
    (cd "$1" && find . \( -type f -o -type l \) | sort | while read -r f; do
      if [ -L "$f" ]; then printf '%s -> %s\n' "$f" "$(readlink "$f")"
      else printf '%s %s\n' "$f" "$(shasum -a 256 "$f" | cut -d' ' -f1)"; fi
    done) ; }
}

own=$(ls "$REPO/mods" | count)
upstream=$(jq 'length' "$REPO/upstream.lock.json")
total=$((own + upstream))

# Fresh install and rerun.
h_fresh=$tmp/home-fresh; mkdir -p "$h_fresh"
run_install "$h_fresh" "$tmp/bin-fresh"
check "fresh install exits 0" "$rc" "0"
check "fresh install puts all mods" "$(ls "$h_fresh/mods" | count)" "$total"
check "fresh install puts the layout" "$([ -f "$h_fresh/layouts/overview-layout.json" ] && echo yes)" "yes"
check "fresh install links space-log" "$(readlink "$tmp/bin-fresh/space-log")" "$h_fresh/mods/space-log/bin/space-log"
before=$(listing "$h_fresh")
run_install "$h_fresh" "$tmp/bin-fresh"
check "a rerun exits 0" "$rc" "0"
check "a rerun changes no file" "$(listing "$h_fresh")" "$before"

# A trailing slash on --home lands in the same home.
h_trailing=$tmp/home-trailing; mkdir -p "$h_trailing"
run_install "$h_trailing/" "$tmp/bin-trailing"
check "the slashed install places the link" "$(readlink "$tmp/bin-trailing/space-log")" "$h_trailing/mods/space-log/bin/space-log"
run_install "$h_trailing" "$tmp/bin-trailing" --uninstall --yes
check "--uninstall with the unslashed home finds the link" "$(gone "$tmp/bin-trailing/space-log")" "gone"

h_trailing_rerun=$tmp/home-trailing-rerun; mkdir -p "$h_trailing_rerun"
run_install "$h_trailing_rerun/" "$tmp/bin-trailing-rerun"
run_install "$h_trailing_rerun" "$tmp/bin-trailing-rerun"
check "the rerun after a slashed install ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "the rerun after a slashed install backs nothing up" "$(said 'backed up')" "no"
check "the rerun after a slashed install fixes no link" "$(said 'fixed')" "no"

# A relative --home / --bin-dir resolves from the folder the install runs in, so
# the recorded paths and the link target hold from anywhere.
oldpwd=$PWD; cd "$tmp"
mkdir -p home-relative
run_install home-relative bin-relative
cd "$oldpwd"
check "a relative install exits 0" "$rc" "0"
check "a relative install links space-log absolutely" "$(readlink "$tmp/bin-relative/space-log")" "$tmp/home-relative/mods/space-log/bin/space-log"
check "a relative install records an absolute bin" "$(jq -r '.bin' "$tmp/home-relative/data/overview-layout/manifest.json")" "$tmp/bin-relative/space-log"
run_install "$tmp/home-relative" "$tmp/bin-relative" --uninstall --yes
check "--uninstall after a relative install finds the link" "$(gone "$tmp/bin-relative/space-log")" "gone"

# An empty --home is not turned into the current folder; the missing-home stop
# still catches it.
emptydir=$tmp/empty-scratch; mkdir -p "$emptydir"
oldpwd=$PWD; cd "$emptydir"
run_install "" "$tmp/bin-empty-home"
cd "$oldpwd"
check "an empty --home exits 1" "$rc" "1"
check "an empty --home names the missing home" "$(said 'no Herdr home')" "yes"
check "an empty --home leaves the current folder empty" "$(ls -A "$emptydir" | count)" "0"

# No --home lands in $HOME/.config/herdr-app.
mkdir -p "$HOME/.config/herdr-app"
out=$(env FAKE_CHECK_COUNT="$tmp/check.count" FAKE_DO_LOG="$tmp/do.log" \
      sh "$REPO/install.sh" --bin-dir "$tmp/bin-default" 2>&1); rc=$?
check "the default home exits 0" "$rc" "0"
check "the default home is under HOME" "$([ -d "$HOME/.config/herdr-app/mods/overview" ] && echo yes)" "yes"

# Flags that take a value say so when it is missing.
h_args=$tmp/home-args; mkdir -p "$h_args"
run_install "$h_args" "$tmp/bin-args" --home
check "--home with no directory exits 2" "$rc" "2"
check "--home names the missing directory" "$(said 'install: --home needs a directory')" "yes"
run_install "$h_args" "$tmp/bin-args" --bin-dir
check "--bin-dir with no directory exits 2" "$rc" "2"
check "--bin-dir names the missing directory" "$(said 'install: --bin-dir needs a directory')" "yes"
run_install "$h_args" "$tmp/bin-args" --replace
check "--replace with no name exits 2" "$rc" "2"
check "--replace names the missing mod name" "$(said 'install: --replace needs a mod name')" "yes"

# Copy by default, --link for the author's live edits.
h_copy=$tmp/home-copy; mkdir -p "$h_copy"
run_install "$h_copy" "$tmp/bin-copy"
check "a default install leaves no links into the clone" "$(find "$h_copy/mods" -type l | count)" "0"
check "a default install copies an own mod" "$([ -d "$h_copy/mods/overview" ] && [ ! -L "$h_copy/mods/overview" ] && echo copy)" "copy"

h_link=$tmp/home-link; mkdir -p "$h_link"
run_install "$h_link" "$tmp/bin-link" --link
check "--link links every own mod" "$(find "$h_link/mods" -type l | count)" "$own"
check "--link keeps upstream mods as folders" "$([ -d "$h_link/mods/wingman" ] && [ ! -L "$h_link/mods/wingman" ] && echo folder)" "folder"
check "--link points an own mod at the clone" "$(readlink "$h_link/mods/overview")" "$REPO/mods/overview"
run_install "$h_link" "$tmp/bin-link" --copy
check "--copy is an unknown argument" "$rc" "2"
check "--copy says unknown argument" "$(said 'unknown argument')" "yes"
run_install "$h_link" "$tmp/bin-link"
check "a rerun without --link ends with copies" "$(find "$h_link/mods" -type l | count)" "0"
run_install "$h_link" "$tmp/bin-link" --link
check "a rerun with --link ends with links" "$(find "$h_link/mods" -type l | count)" "$own"
run_install "$h_link" "$tmp/bin-link" --uninstall --yes
check "--uninstall removes the links" "$(find "$h_link/mods" -type l | count)" "0"
check "--uninstall leaves no placed mods" "$(ls -A "$h_link/mods" | count)" "0"
check "the clone's own mod is untouched" "$([ -f "$REPO/mods/overview/main.js" ] && echo yes)" "yes"

# The install records what it placed, and a name it did not place stops it.
h_manifest=$tmp/home-manifest; mkdir -p "$h_manifest"
run_install "$h_manifest" "$tmp/bin-manifest"
mf=$h_manifest/data/overview-layout/manifest.json
check "a fresh install writes the manifest" "$([ -f "$mf" ] && echo yes)" "yes"
check "the manifest names all mods" "$(jq -r '.mods | length' "$mf")" "$total"
check "the manifest records copy mode" "$(jq -r '.mods.overview.mode' "$mf")" "copy"
check "the manifest names the layout" "$(jq -r '.layout.placed' "$mf")" "true"
check "the manifest names the bin link" "$(jq -r '.bin' "$mf")" "$tmp/bin-manifest/space-log"

h_taken_mod=$tmp/home-taken-mod; mkdir -p "$h_taken_mod/mods/wingman"
echo 'zorbletta wingman' > "$h_taken_mod/mods/wingman/main.js"
echo '{"place":"none","title":"zorbletta"}' > "$h_taken_mod/mods/wingman/mod.json"
before=$(listing "$h_taken_mod")
run_install "$h_taken_mod" "$tmp/bin-taken-mod"
check "a taken mod name stops the install" "$rc" "1"
check "the stop names the taken mod" "$(said 'wingman')" "yes"
check "the stop gives the --replace form" "$(said '--replace wingman')" "yes"
check "a taken stop runs no checks" "$(said 'checking ')" "no"
check "a stopped install changes no file" "$(listing "$h_taken_mod")" "$before"

h_taken_bin=$tmp/home-taken-bin; mkdir -p "$h_taken_bin" "$tmp/bin-taken-bin"
echo 'zorbletta space-log' > "$tmp/bin-taken-bin/space-log"
before=$(listing "$h_taken_bin"); bin_before=$(listing "$tmp/bin-taken-bin")
run_install "$h_taken_bin" "$tmp/bin-taken-bin"
check "a taken space-log stops the install" "$rc" "1"
check "the stop suggests --bin-dir" "$(said '--bin-dir')" "yes"
check "a stopped install changes no file" "$(listing "$h_taken_bin")" "$before"
check "the person's space-log is untouched" "$(listing "$tmp/bin-taken-bin")" "$bin_before"

# A file or folder where the recorded space-log link goes is taken; a link that was
# re-pointed is fixed back to this layout's command.
h_bin_file=$tmp/home-bin-file; mkdir -p "$h_bin_file"
run_install "$h_bin_file" "$tmp/bin-file"
rm "$tmp/bin-file/space-log"
echo 'zorbletta script' > "$tmp/bin-file/space-log"
run_install "$h_bin_file" "$tmp/bin-file"
check "a file at the recorded space-log path stops the install" "$rc" "1"
check "the stop says taken" "$(said 'taken')" "yes"
check "the person's file is untouched" "$(cat "$tmp/bin-file/space-log")" "zorbletta script"

h_repoint=$tmp/home-repoint; mkdir -p "$h_repoint"
run_install "$h_repoint" "$tmp/bin-repoint"
ln -sfn /usr/bin/true "$tmp/bin-repoint/space-log"
run_install "$h_repoint" "$tmp/bin-repoint"
check "a re-pointed recorded link is fixed" "$(readlink "$tmp/bin-repoint/space-log")" "$h_repoint/mods/space-log/bin/space-log"
check "the fix says fixed" "$(said 'fixed')" "yes"

h_bin_link_elsewhere=$tmp/home-bin-link-elsewhere; mkdir -p "$h_bin_link_elsewhere" "$tmp/bin-link-elsewhere"
ln -s /usr/bin/true "$tmp/bin-link-elsewhere/space-log"
run_install "$h_bin_link_elsewhere" "$tmp/bin-link-elsewhere"
check "an unrecorded link elsewhere stops the install" "$rc" "1"
check "the stop says taken" "$(said 'taken')" "yes"
check "the link still points elsewhere" "$(readlink "$tmp/bin-link-elsewhere/space-log")" "/usr/bin/true"

h_identical=$tmp/home-identical; mkdir -p "$h_identical/mods"
cp -R "$REPO/mods/dock-badge" "$h_identical/mods/dock-badge"
before=$(listing "$h_identical/mods/dock-badge")
run_install "$h_identical" "$tmp/bin-identical"
mf=$h_identical/data/overview-layout/manifest.json
check "an identical unplaced mod is left alone" "$(listing "$h_identical/mods/dock-badge")" "$before"
check "an identical unplaced mod is adopted as this layout's" "$(jq -r '.mods["dock-badge"].placed | length' "$mf")" "64"

h_replaced=$tmp/home-replaced; mkdir -p "$h_replaced/mods/wingman"
echo 'zorbletta wingman' > "$h_replaced/mods/wingman/main.js"
run_install "$h_replaced" "$tmp/bin-replaced" --replace wingman
mf=$h_replaced/data/overview-layout/manifest.json
backup_path=$(echo "$h_replaced"/.overview-layout-backup/*/wingman)
check "--replace exits 0" "$rc" "0"
check "--replace moves the person's mod aside" "$(grep -c zorbletta "$backup_path/main.js")" "1"
check "--replace leaves none of the person's mod" "$(grep -rl zorbletta "$h_replaced/mods/wingman" | count)" "0"
check "--replace places this layout's mod" "$(cmp -s "$h_replaced/mods/wingman/mod.json" "$h_fresh/mods/wingman/mod.json" && echo same)" "same"
check "the manifest records the backup path" "$(jq -r '.mods.wingman.replaced' "$mf")" "$backup_path"

# A placed mod the person edited afterwards is theirs: the install stops on it until
# --replace names it.
h_edited=$tmp/home-edited; mkdir -p "$h_edited"
run_install "$h_edited" "$tmp/bin-edited"
check "the manifest records a fingerprint of each placed mod" "$(jq -r '.mods.overview.placed | length' "$h_edited/data/overview-layout/manifest.json")" "64"
echo '# QUIBBLEFROTH' >> "$h_edited/mods/overview/main.js"
before=$(listing "$h_edited")
run_install "$h_edited" "$tmp/bin-edited"
check "an edit made after the install stops it" "$rc" "1"
check "the stop names the edited mod" "$(said 'mods/overview has edits made after this layout placed it')" "yes"
check "the stop gives the --replace form" "$(said '--replace overview')" "yes"
check "the stopped install keeps the edit" "$(listing "$h_edited")" "$before"
run_install "$h_edited" "$tmp/bin-edited" --replace overview
check "--replace over an edit exits 0" "$rc" "0"
check "--replace puts this layout's mod back" "$(diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$REPO/mods/overview" "$h_edited/mods/overview" 2>&1)" ""
check "--replace backs the edit up" "$(grep -rl QUIBBLEFROTH "$h_edited/.overview-layout-backup" | count)" "1"
echo '{}' > "$h_edited/mods/overview/jsconfig.json"; echo x > "$h_edited/mods/overview/.DS_Store"; echo x > "$h_edited/mods/overview/herdr.d.ts"
before=$(listing "$h_edited")
run_install "$h_edited" "$tmp/bin-edited"
check "files Herdr writes into mod folders are ignored" "$(listing "$h_edited")" "$before"

# A newer version of this layout updates a mod the person did not touch, with no
# --replace and no backup. The newer version is a copy of this repo without its git
# history, so only the manifest's record can tell the mod is untouched.
h_newer=$tmp/home-newer; mkdir -p "$h_newer"
run_install "$h_newer" "$tmp/bin-newer"
newer=$tmp/repo-newer
rsync -a --exclude .git --exclude .cache "$REPO/" "$newer/"
ln -s "$REPO/.cache" "$newer/.cache"
echo '// QUIBBLEFROTH newer' >> "$newer/mods/overview/main.js"
out=$(env FAKE_CHECK_COUNT="$tmp/check.count" FAKE_DO_LOG="$tmp/do.log" \
      sh "$newer/install.sh" --home "$h_newer" --bin-dir "$tmp/bin-newer" 2>&1); rc=$?
check "a newer layout over untouched mods exits 0" "$rc" "0"
check "a newer layout updates the untouched mod" "$(tail -n 1 "$h_newer/mods/overview/main.js")" "// QUIBBLEFROTH newer"
check "a newer layout backs nothing up" "$(said 'backed up')" "no"
before=$(listing "$h_newer")
out=$(env FAKE_CHECK_COUNT="$tmp/check.count" FAKE_DO_LOG="$tmp/do.log" \
      sh "$newer/install.sh" --home "$h_newer" --bin-dir "$tmp/bin-newer" 2>&1); rc=$?
check "a rerun of the newer layout exits 0" "$rc" "0"
check "a rerun of the newer layout changes no file" "$(listing "$h_newer")" "$before"

# A home the first release of this layout installed (no manifest, its own mods and
# upstream mods at that release's versions) updates without --replace: each mod
# matches a version this repo's history shipped.
first=$tmp/repo-first
mkdir -p "$first"
git -C "$REPO" archive 08362f5 | tar -x -C "$first"
ln -s "$REPO/.cache" "$first/.cache"
h_first=$tmp/home-first; mkdir -p "$h_first"
env FAKE_CHECK_COUNT="$tmp/check.count" FAKE_DO_LOG="$tmp/do.log" \
  sh "$first/install.sh" --home "$h_first" --bin-dir "$tmp/bin-first" --copy >/dev/null 2>&1
check "the first release's install leaves an older overview" "$(diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$REPO/mods/overview" "$h_first/mods/overview" >/dev/null 2>&1 && echo same || echo older)" "older"
check "the first release's install leaves an older wingman" "$(diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$h_fresh/mods/wingman" "$h_first/mods/wingman" >/dev/null 2>&1 && echo same || echo older)" "older"
run_install "$h_first" "$tmp/bin-first"
check "an install over the first release exits 0" "$rc" "0"
check "an install over the first release finds nothing taken" "$(said 'taken')" "no"
check "an install over the first release backs nothing up" "$(said 'backed up')" "no"
check "an install over the first release updates an own mod" "$(diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$REPO/mods/overview" "$h_first/mods/overview" 2>&1)" ""
check "an install over the first release updates an upstream mod" "$(diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$h_fresh/mods/wingman" "$h_first/mods/wingman" 2>&1)" ""
check "an install over the first release records every mod" "$(jq -r '[.mods[] | select(.placed | length == 64)] | length' "$h_first/data/overview-layout/manifest.json")" "$total"

# An own mod this layout never shipped in that shape is the person's.
h_own_foreign=$tmp/home-own-foreign; mkdir -p "$h_own_foreign/mods/overview"
echo 'zorbletta overview' > "$h_own_foreign/mods/overview/main.js"
run_install "$h_own_foreign" "$tmp/bin-own-foreign"
check "an unknown own-mod folder stops the install" "$rc" "1"
check "the stop says it is not this layout's" "$(said 'mods/overview is not this layout')" "yes"

# A recorded backup that holds an earlier version of this layout's own mod is not the
# person's: the next install drops it from the record, so --uninstall removes the mod.
h_stale=$tmp/home-stale; mkdir -p "$h_stale"
run_install "$h_stale" "$tmp/bin-stale"
stale_backup=$h_stale/.overview-layout-backup/2026-01-01T000000/overview
mkdir -p "$stale_backup"; cp -R "$first/mods/overview/." "$stale_backup/"
jq --arg r "$stale_backup" '.mods.overview.replaced = $r' "$h_stale/data/overview-layout/manifest.json" > "$tmp/mf.json"
cp "$tmp/mf.json" "$h_stale/data/overview-layout/manifest.json"
run_install "$h_stale" "$tmp/bin-stale"
check "a backup of an earlier own mod is dropped from the record" "$(jq -r '.mods.overview.replaced' "$h_stale/data/overview-layout/manifest.json")" "null"
check "the dropped backup stays on disk" "$([ -f "$stale_backup/main.js" ] && echo kept)" "kept"
run_install "$h_stale" "$tmp/bin-stale" --uninstall --yes
check "--uninstall then removes the own mod" "$(gone "$h_stale/mods/overview")" "gone"

# An unreadable manifest stops install and uninstall before anything changes.
h_manifest_bad=$tmp/home-manifest-bad; mkdir -p "$h_manifest_bad"
run_install "$h_manifest_bad" "$tmp/bin-manifest-bad"
printf '{"version":1,' > "$h_manifest_bad/data/overview-layout/manifest.json"
before=$(listing "$h_manifest_bad")
run_install "$h_manifest_bad" "$tmp/bin-manifest-bad"
check "an unreadable manifest stops the install" "$rc" "1"
check "the stop prints the message once" "$(printf '%s\n' "$out" | grep -c 'not a usable manifest')" "1"
check "an unreadable manifest changes no file" "$(listing "$h_manifest_bad")" "$before"
rm -f "$tmp/do.log"
run_with "FAKE_LAYOUT=overview-layout" "$h_manifest_bad" "$tmp/bin-manifest-bad" --uninstall --yes
check "--uninstall over a broken manifest exits 1" "$rc" "1"
check "the uninstall stop says not a usable manifest" "$(said 'not a usable manifest')" "yes"
check "the stopped uninstall makes no do call" "$([ -s "$tmp/do.log" ] && echo has-calls || echo empty)" "empty"
check "the stopped uninstall removes no mod" "$(ls "$h_manifest_bad/mods" | count)" "$total"

h_manifest_empty=$tmp/home-manifest-empty; mkdir -p "$h_manifest_empty"
run_install "$h_manifest_empty" "$tmp/bin-manifest-empty"
: > "$h_manifest_empty/data/overview-layout/manifest.json"
before=$(listing "$h_manifest_empty")
run_install "$h_manifest_empty" "$tmp/bin-manifest-empty"
check "an empty manifest stops the install" "$rc" "1"
check "an empty manifest changes no file" "$(listing "$h_manifest_empty")" "$before"
run_install "$h_manifest_empty" "$tmp/bin-manifest-empty" --uninstall --yes
check "--uninstall over an empty manifest exits 1" "$rc" "1"
check "the empty-manifest uninstall removes no mod" "$(ls "$h_manifest_empty/mods" | count)" "$total"
check "the empty manifest file stays" "$([ -f "$h_manifest_empty/data/overview-layout/manifest.json" ] && echo yes)" "yes"

h_manifest_list=$tmp/home-manifest-list; mkdir -p "$h_manifest_list"
run_install "$h_manifest_list" "$tmp/bin-manifest-list"
printf '[]\n' > "$h_manifest_list/data/overview-layout/manifest.json"
before=$(listing "$h_manifest_list")
run_install "$h_manifest_list" "$tmp/bin-manifest-list"
check "a list manifest stops the install" "$rc" "1"
check "the stop says not a usable manifest" "$(said 'not a usable manifest')" "yes"
check "a list manifest changes no file" "$(listing "$h_manifest_list")" "$before"
run_install "$h_manifest_list" "$tmp/bin-manifest-list" --uninstall --yes
check "--uninstall over a list manifest exits 1" "$rc" "1"
check "the uninstall stop says not a usable manifest" "$(said 'not a usable manifest')" "yes"

# A mod recorded but not fully placed is repaired on rerun: a stand-in rsync that
# fails only when placing overview-git.
realrsync=$(command -v rsync)
rsyncfail=$tmp/rsyncfail-bin; mkdir -p "$rsyncfail"
cat > "$rsyncfail/rsync" <<EOF
#!/bin/sh
for last; do :; done
case \$last in */mods/overview-git/) exit 23 ;; esac
exec "$realrsync" "\$@"
EOF
chmod +x "$rsyncfail/rsync"

h_half_placed=$tmp/home-half-placed; mkdir -p "$h_half_placed"
run_with "PATH=$rsyncfail:$PATH" "$h_half_placed" "$tmp/bin-half-placed"
check "a mid-place failure exits 23" "$rc" "23"
run_install "$h_half_placed" "$tmp/bin-half-placed"
check "a rerun repairs the half-placed mod" "$rc" "0"
check "the half-placed mod equals the repo's" "$(diff -rq -x jsconfig.json -x '*.d.ts' -x .DS_Store "$REPO/mods/overview-git" "$h_half_placed/mods/overview-git" 2>&1)" ""

h_replace_half=$tmp/home-replace-half; mkdir -p "$h_replace_half/mods/overview-git"
echo zorbletta > "$h_replace_half/mods/overview-git/main.js"
run_with "PATH=$rsyncfail:$PATH" "$h_replace_half" "$tmp/bin-replace-half" --replace overview-git
check "a --replace mid-place failure exits 23" "$rc" "23"
run_install "$h_replace_half" "$tmp/bin-replace-half" --replace overview-git
check "the --replace rerun exits 0" "$rc" "0"
run_install "$h_replace_half" "$tmp/bin-replace-half" --uninstall --yes
check "the person's mod comes back" "$(cat "$h_replace_half/mods/overview-git/main.js")" "zorbletta"

# --uninstall puts the home back.
h_empty=$tmp/home-empty; mkdir -p "$h_empty"
run_install "$h_empty" "$tmp/bin-empty" --uninstall --yes
check "--uninstall with nothing installed exits 0" "$rc" "0"
check "--uninstall with nothing installed says so" "$(said 'nothing installed')" "yes"
check "it changes nothing" "$(ls -A "$h_empty" | count)" "0"

h_seeded=$tmp/home-seeded; mkdir -p "$h_seeded/mods/wingman" "$h_seeded/layouts" "$h_seeded/data/space-log"
echo 'zorbletta wingman' > "$h_seeded/mods/wingman/main.js"
echo '{"place":"none","title":"zorbletta"}' > "$h_seeded/mods/wingman/mod.json"
printf '{"global":{"cmd-1":"space.select:1"},"layout:other":{"cmd-2":"x"}}\n' > "$h_seeded/keys.json"
echo '{"name":"other"}' > "$h_seeded/layouts/other.json"
echo x > "$h_seeded/data/space-log/log.json"
keys_before=$(cat "$h_seeded/keys.json")
run_install "$h_seeded" "$tmp/bin-seeded" --replace wingman
check "install over a seeded home exits 0" "$rc" "0"
check "the seeded install places the link" "$(readlink "$tmp/bin-seeded/space-log")" "$h_seeded/mods/space-log/bin/space-log"
run_install "$h_seeded" "$tmp/bin-seeded" --uninstall --yes
check "--uninstall exits 0" "$rc" "0"
check "the person's mod is restored" "$(cat "$h_seeded/mods/wingman/main.js")" "zorbletta wingman"
check "the placed mods are gone" "$(ls "$h_seeded/mods")" "wingman"
check "the placed layout is gone" "$(gone "$h_seeded/layouts/overview-layout.json")" "gone"
check "the person's other layout stays" "$(cat "$h_seeded/layouts/other.json")" '{"name":"other"}'
check "the keys section is gone" "$(jq 'has("layout:overview-layout")' "$h_seeded/keys.json")" "false"
check "the person's keys are as they were" "$(jq -S . "$h_seeded/keys.json")" "$(printf '%s' "$keys_before" | jq -S .)"
check "the bin link is gone" "$(gone "$tmp/bin-seeded/space-log")" "gone"
check "data/overview-layout is gone" "$(gone "$h_seeded/data/overview-layout")" "gone"
check "the person's data folder stays" "$(cat "$h_seeded/data/space-log/log.json")" "x"
check "the backup folder is left" "$([ -d "$h_seeded/.overview-layout-backup" ] && echo kept)" "kept"
check "the backup path is printed" "$(said 'overview-layout-backup')" "yes"
run_install "$h_seeded" "$tmp/bin-seeded" --uninstall --yes
check "a second --uninstall is a no-op" "$rc" "0"

# --uninstall says what it removes and asks first; --yes skips the question.
h_ask=$tmp/home-ask; mkdir -p "$h_ask"
run_install "$h_ask" "$tmp/bin-ask"
before=$(listing "$h_ask")
run_install "$h_ask" "$tmp/bin-ask" --uninstall </dev/null
check "an unanswered question exits 1" "$rc" "1"
check "an unanswered question removes nothing" "$(said 'nothing removed')" "yes"
check "the question lists a recorded mod" "$(said 'overview-git')" "yes"
check "the question warns about lost edits" "$(said 'is lost')" "yes"
check "an unanswered question changes no file" "$(listing "$h_ask")" "$before"
run_install "$h_ask" "$tmp/bin-ask" --uninstall <<EOF
n
EOF
check "a no answer exits 1" "$rc" "1"
check "a no answer changes no file" "$(listing "$h_ask")" "$before"

h_ask_y=$tmp/home-ask-y; mkdir -p "$h_ask_y"
run_install "$h_ask_y" "$tmp/bin-ask-y"
run_install "$h_ask_y" "$tmp/bin-ask-y" --uninstall <<EOF
y
EOF
check "a yes answer exits 0" "$rc" "0"
check "a yes answer removes a placed mod" "$(gone "$h_ask_y/mods/overview")" "gone"

h_ask_flag=$tmp/home-ask-flag; mkdir -p "$h_ask_flag"
run_install "$h_ask_flag" "$tmp/bin-ask-flag"
run_install "$h_ask_flag" "$tmp/bin-ask-flag" --uninstall --yes
check "--yes exits 0" "$rc" "0"
check "--yes asks nothing" "$(said 'remove them?')" "no"

h_keys_late=$tmp/home-keys-late; mkdir -p "$h_keys_late"
run_install "$h_keys_late" "$tmp/bin-keys-late"
check "a home with no keys.json gets none" "$([ -e "$h_keys_late/keys.json" ] || echo none)" "none"
check "the missing keys file is a note" "$(said 'no keys.json')" "yes"
printf '{"global":{}}\n' > "$h_keys_late/keys.json"
run_install "$h_keys_late" "$tmp/bin-keys-late"
check "a rerun binds the section" "$(jq 'has("layout:overview-layout")' "$h_keys_late/keys.json")" "true"

# A zero-byte keys.json counts as no keys file: the note prints, nothing is
# written, and the manifest records no keys.
h_keys_empty=$tmp/home-keys-empty; mkdir -p "$h_keys_empty"
: > "$h_keys_empty/keys.json"
run_install "$h_keys_empty" "$tmp/bin-keys-empty"
check "an empty keys.json run ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "an empty keys.json binds nothing" "$(said 'keys: bound')" "no"
check "an empty keys.json is the no-keys note" "$(said 'no keys.json')" "yes"
check "an empty keys.json stays empty" "$(wc -c < "$h_keys_empty/keys.json" | tr -d ' ')" "0"
check "an empty keys.json records no keys" "$(jq -c '.keys' "$h_keys_empty/data/overview-layout/manifest.json")" "null"

# A keys.json that is not a JSON object is left alone: a note, no bind, no record,
# the file byte-for-byte.
h_keys_nl=$tmp/home-keys-nl; mkdir -p "$h_keys_nl"
printf '\n' > "$h_keys_nl/keys.json"
run_install "$h_keys_nl" "$tmp/bin-keys-nl"
check "a whitespace keys.json ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "a whitespace keys.json binds nothing" "$(said 'keys: bound')" "no"
check "a whitespace keys.json is a note" "$(said 'not a JSON object')" "yes"
check "a whitespace keys.json is unchanged" "$(cat "$h_keys_nl/keys.json")" "$(printf '\n')"
check "a whitespace keys.json records no keys" "$(jq -c '.keys' "$h_keys_nl/data/overview-layout/manifest.json")" "null"

h_keys_half=$tmp/home-keys-half; mkdir -p "$h_keys_half"
printf '{"global":' > "$h_keys_half/keys.json"
run_install "$h_keys_half" "$tmp/bin-keys-half"
check "a truncated keys.json ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "a truncated keys.json binds nothing" "$(said 'keys: bound')" "no"
check "a truncated keys.json is a note" "$(said 'not a JSON object')" "yes"
check "a truncated keys.json is unchanged" "$(cat "$h_keys_half/keys.json")" '{"global":'
check "a truncated keys.json records no keys" "$(jq -c '.keys' "$h_keys_half/data/overview-layout/manifest.json")" "null"

h_keys_break=$tmp/home-keys-break; mkdir -p "$h_keys_break"
printf '{"global":{}}\n' > "$h_keys_break/keys.json"
run_install "$h_keys_break" "$tmp/bin-keys-break"
printf '{"global":' > "$h_keys_break/keys.json"
run_install "$h_keys_break" "$tmp/bin-keys-break" --uninstall --yes
check "--uninstall over a broken keys.json exits 0" "$rc" "0"
check "--uninstall removes the placed mod" "$(gone "$h_keys_break/mods/overview")" "gone"
check "--uninstall notes the broken keys.json" "$(said 'not a JSON object')" "yes"
check "--uninstall leaves the broken file" "$(cat "$h_keys_break/keys.json")" '{"global":'

# A keys section the install did not place is the person's, same as a layout file.
h_keys_kept=$tmp/home-keys-kept; mkdir -p "$h_keys_kept"
printf '{"global":{"cmd-1":"x"},"layout:overview-layout":{"cmd-9":"zorbletta.command"}}\n' > "$h_keys_kept/keys.json"
run_install "$h_keys_kept" "$tmp/bin-keys-kept"
check "the person's keys section is left" "$(jq -S -c '.["layout:overview-layout"]' "$h_keys_kept/keys.json")" '{"cmd-9":"zorbletta.command"}'
check "a kept keys section says so" "$(said 'kept your layout:overview-layout')" "yes"
check "a kept keys section is not bound" "$(said 'bound the 5 keys')" "no"
check "a kept keys section is not recorded" "$(jq -r '.keys' "$h_keys_kept/data/overview-layout/manifest.json")" "null"
run_install "$h_keys_kept" "$tmp/bin-keys-kept" --uninstall --yes
check "--uninstall leaves the unrecorded keys section" "$(jq -S -c '.["layout:overview-layout"]' "$h_keys_kept/keys.json")" '{"cmd-9":"zorbletta.command"}'
check "--uninstall keeps the person's keys file" "$(jq -r '.global["cmd-1"]' "$h_keys_kept/keys.json")" "x"

h_keys_same=$tmp/home-keys-same; mkdir -p "$h_keys_same"
jq -n --slurpfile s "$REPO/keys.json" '{global:{"cmd-1":"x"}} + $s[0]' > "$h_keys_same/keys.json"
keys_before=$(cat "$h_keys_same/keys.json")
run_install "$h_keys_same" "$tmp/bin-keys-same"
check "the equal-section run ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "an equal unrecorded keys section is left" "$(cat "$h_keys_same/keys.json")" "$keys_before"
check "an equal unrecorded section is not recorded" "$(jq -r '.keys' "$h_keys_same/data/overview-layout/manifest.json")" "null"

h_switch=$tmp/home-switch; mkdir -p "$h_switch"
run_with "FAKE_LAYOUT=overview-layout" "$h_switch" "$tmp/bin-switch"
rm -f "$tmp/do.log"
run_with "FAKE_LAYOUT=overview-layout" "$h_switch" "$tmp/bin-switch" --uninstall --yes
check "uninstall switches an app on the layout to main" "$(cat "$tmp/do.log")" "layout.switch --name main"

h_switch_fails=$tmp/home-switch-fails; mkdir -p "$h_switch_fails"
run_with "FAKE_LAYOUT=overview-layout" "$h_switch_fails" "$tmp/bin-switch-fails"
touch "$tmp/do.log.fail"
run_with "FAKE_LAYOUT=overview-layout" "$h_switch_fails" "$tmp/bin-switch-fails" --uninstall --yes
rm -f "$tmp/do.log.fail"
check "a failed switch to main stops the uninstall" "$rc" "1"
check "the stop says nothing was removed" "$(said 'could not switch the app to main')" "yes"
check "the mods are still there" "$(ls "$h_switch_fails/mods" | count)" "$total"

h_status_fails=$tmp/home-status-fails; mkdir -p "$h_status_fails"
run_install "$h_status_fails" "$tmp/bin-status-fails"
run_with "FAKE_STATUS_FAIL=1" "$h_status_fails" "$tmp/bin-status-fails" --uninstall --yes
check "uninstall works when the app is not running" "$rc" "0"
check "and still removes the placed mods" "$([ -d "$h_status_fails/mods" ] && ls "$h_status_fails/mods" | count || echo 0)" "0"

h_no_app=$tmp/home-no-app; mkdir -p "$h_no_app"
run_install "$h_no_app" "$tmp/bin-no-app"
noapp=$tmp/noapp-bin; mkdir -p "$noapp"
ln -s "$(command -v jq)" "$noapp/jq"
run_with "PATH=$noapp:/usr/bin:/bin" "$h_no_app" "$tmp/bin-no-app" --uninstall --yes
check "--uninstall without herdr-app exits 0" "$rc" "0"
check "it notes the missing app" "$(said 'herdr-app is not on PATH')" "yes"
check "the mods are removed" "$(ls -A "$h_no_app/mods" | count)" "0"

h_unsafe_name=$tmp/home-unsafe-name; mkdir -p "$h_unsafe_name"
run_install "$h_unsafe_name" "$tmp/bin-unsafe-name"
jq '.mods["../zorbletta-keep"] = {mode:"copy",replaced:null}' \
  "$h_unsafe_name/data/overview-layout/manifest.json" > "$tmp/mf.json"
cp "$tmp/mf.json" "$h_unsafe_name/data/overview-layout/manifest.json"
mkdir -p "$h_unsafe_name/zorbletta-keep"; echo keep > "$h_unsafe_name/zorbletta-keep/file"
run_install "$h_unsafe_name" "$tmp/bin-unsafe-name" --uninstall --yes
check "--uninstall skips an unsafe manifest name" "$(cat "$h_unsafe_name/zorbletta-keep/file")" "keep"
check "the skip names the entry" "$(said 'skipping the unsafe mod name ../zorbletta-keep')" "yes"

h_kept_data=$tmp/home-kept-data; mkdir -p "$h_kept_data/data/space-log" "$h_kept_data/data/zorbletta"
echo x > "$h_kept_data/data/space-log/log.json"
echo x > "$h_kept_data/data/zorbletta/log.json"
run_install "$h_kept_data" "$tmp/bin-kept-data"
run_install "$h_kept_data" "$tmp/bin-kept-data" --uninstall --yes
check "kept lines name this layout's data" "$(said "kept $h_kept_data/data/space-log")" "yes"
check "kept lines skip other data" "$(said 'data/zorbletta')" "no"

# A data/ folder the install created goes away on uninstall when it is empty; the
# person's own folder, and one anything still uses, stays.
h_data_new=$tmp/home-data-new; mkdir -p "$h_data_new"
run_install "$h_data_new" "$tmp/bin-data-new"
run_install "$h_data_new" "$tmp/bin-data-new" --uninstall --yes
check "uninstall removes a data folder it created" "$(gone "$h_data_new/data")" "gone"

h_data_own=$tmp/home-data-own; mkdir -p "$h_data_own/data"
run_install "$h_data_own" "$tmp/bin-data-own"
run_install "$h_data_own" "$tmp/bin-data-own" --uninstall --yes
check "uninstall keeps the person's own data folder" "$([ -d "$h_data_own/data" ] && echo kept)" "kept"

h_data_used=$tmp/home-data-used; mkdir -p "$h_data_used"
run_install "$h_data_used" "$tmp/bin-data-used"
mkdir -p "$h_data_used/data/space-log/zorbletta"
run_install "$h_data_used" "$tmp/bin-data-used" --uninstall --yes
check "uninstall keeps a data folder still in use" "$([ -d "$h_data_used/data/space-log/zorbletta" ] && echo kept)" "kept"

h_kept_dup=$tmp/home-kept-dup; mkdir -p "$h_kept_dup/data/gitview" "$h_kept_dup/data/gitview-diff"
echo x > "$h_kept_dup/data/gitview/log.json"
echo x > "$h_kept_dup/data/gitview-diff/log.json"
run_install "$h_kept_dup" "$tmp/bin-kept-dup"
run_install "$h_kept_dup" "$tmp/bin-kept-dup" --uninstall --yes
check "a kept folder prints on one line" "$(printf '%s\n' "$out" | grep -c "kept $h_kept_dup/data/gitview-diff")" "1"
check "a kept parent folder prints on one line" "$(printf '%s\n' "$out" | grep -c "kept $h_kept_dup/data/gitview$")" "1"

h_relinked=$tmp/home-relinked; mkdir -p "$h_relinked"; echo elsewhere > "$tmp/elsewhere"
run_install "$h_relinked" "$tmp/bin-relinked"
ln -sfn "$tmp/elsewhere" "$tmp/bin-relinked/space-log"
run_install "$h_relinked" "$tmp/bin-relinked" --uninstall --yes
check "a re-pointed space-log link is left" "$(readlink "$tmp/bin-relinked/space-log")" "$tmp/elsewhere"

h_bin_moved=$tmp/home-bin-moved; mkdir -p "$h_bin_moved"
run_install "$h_bin_moved" "$tmp/bin-moved-a"
check "the first install places the old link" "$(readlink "$tmp/bin-moved-a/space-log")" "$h_bin_moved/mods/space-log/bin/space-log"
run_install "$h_bin_moved" "$tmp/bin-moved-b"
check "a changed --bin-dir removes the old link" "$(gone "$tmp/bin-moved-a/space-log")" "gone"
check "the removal is reported" "$(said "removed $tmp/bin-moved-a/space-log")" "yes"
check "the new link is placed" "$(readlink "$tmp/bin-moved-b/space-log")" "$h_bin_moved/mods/space-log/bin/space-log"
run_install "$h_bin_moved" "$tmp/bin-moved-b" --uninstall --yes
check "--uninstall removes the moved link" "$(gone "$tmp/bin-moved-b/space-log")" "gone"

# A changed --bin-dir where the new path already holds a link the install did not
# place: the manifest records no bin link at all.
h_bin_unrecorded=$tmp/home-bin-unrecorded; mkdir -p "$h_bin_unrecorded" "$tmp/bin-unrecorded-a" "$tmp/bin-unrecorded-b"
run_install "$h_bin_unrecorded" "$tmp/bin-unrecorded-a"
check "the first install places the recorded link" "$(readlink "$tmp/bin-unrecorded-a/space-log")" "$h_bin_unrecorded/mods/space-log/bin/space-log"
ln -s "$h_bin_unrecorded/mods/space-log/bin/space-log" "$tmp/bin-unrecorded-b/space-log"
run_install "$h_bin_unrecorded" "$tmp/bin-unrecorded-b"
check "the old recorded link is removed" "$(gone "$tmp/bin-unrecorded-a/space-log")" "gone"
check "the manifest records no bin link" "$(jq -r '.bin' "$h_bin_unrecorded/data/overview-layout/manifest.json")" "null"
check "the unrecorded link is left" "$(readlink "$tmp/bin-unrecorded-b/space-log")" "$h_bin_unrecorded/mods/space-log/bin/space-log"

h_bin_slash=$tmp/home-bin-slash; mkdir -p "$h_bin_slash"
run_install "$h_bin_slash" "$tmp/bin-slash/"
check "a slashed --bin-dir is recorded unslashed" "$(jq -r '.bin' "$h_bin_slash/data/overview-layout/manifest.json")" "$tmp/bin-slash/space-log"

# The layout record: the person's layout is kept, --update-layout replaces it, and
# --uninstall restores it.
h_layout_kept=$tmp/home-layout-kept; mkdir -p "$h_layout_kept/layouts"
echo '{"name":"zorbletta"}' > "$h_layout_kept/layouts/overview-layout.json"
run_install "$h_layout_kept" "$tmp/bin-layout-kept"
check "the person's layout is left unchanged" "$(cat "$h_layout_kept/layouts/overview-layout.json")" '{"name":"zorbletta"}'
check "a kept layout says so" "$(said 'kept yours')" "yes"
run_install "$h_layout_kept" "$tmp/bin-layout-kept" --update-layout
check "--update-layout places the repo's" "$(cmp -s "$REPO/layouts/overview-layout.json" "$h_layout_kept/layouts/overview-layout.json" && echo same)" "same"
check "the person's layout is in the backup" "$(grep -rl zorbletta "$h_layout_kept"/.overview-layout-backup | count)" "1"
check "the manifest records the replaced layout" "$(jq -r '.layout.replaced' "$h_layout_kept/data/overview-layout/manifest.json")" "$(echo "$h_layout_kept"/.overview-layout-backup/*/overview-layout.json)"
check "a replaced layout says so" "$(said 'replaced yours')" "yes"
run_install "$h_layout_kept" "$tmp/bin-layout-kept" --uninstall --yes
check "--uninstall puts the person's layout back" "$(cat "$h_layout_kept/layouts/overview-layout.json")" '{"name":"zorbletta"}'

h_layout_update=$tmp/home-layout-update; mkdir -p "$h_layout_update"
run_install "$h_layout_update" "$tmp/bin-layout-update"
echo x >> "$h_layout_update/layouts/overview-layout.json"
run_install "$h_layout_update" "$tmp/bin-layout-update" --update-layout
check "--update-layout over a placed layout says updated" "$(said 'layout: updated')" "yes"
run_install "$h_layout_update" "$tmp/bin-layout-update" --uninstall --yes
check "--uninstall removes the placed layout" "$(gone "$h_layout_update/layouts/overview-layout.json")" "gone"

h_layout_deleted=$tmp/home-layout-deleted; mkdir -p "$h_layout_deleted/layouts"
echo '{"name":"zorbletta"}' > "$h_layout_deleted/layouts/overview-layout.json"
run_install "$h_layout_deleted" "$tmp/bin-layout-deleted" --update-layout
rm "$h_layout_deleted/layouts/overview-layout.json"
run_install "$h_layout_deleted" "$tmp/bin-layout-deleted"
check "a deleted placed layout is re-placed" "$(cmp -s "$REPO/layouts/overview-layout.json" "$h_layout_deleted/layouts/overview-layout.json" && echo same)" "same"
run_install "$h_layout_deleted" "$tmp/bin-layout-deleted" --uninstall --yes
check "--uninstall still restores the person's layout" "$(cat "$h_layout_deleted/layouts/overview-layout.json")" '{"name":"zorbletta"}'

# The 5 keys bind only while this layout shows.
check "the repo's keys.json holds only the layout section" "$(jq -r 'keys | join(",")' "$REPO/keys.json")" "layout:overview-layout"
h_keys=$tmp/home-keys; mkdir -p "$h_keys"
printf '{"global":{"cmd-g":"pane.split:right","cmd-shift-o":"mod.open:overview","cmd-1":"space.select:1"},"terminal":{"ctrl-c":"x"}}\n' > "$h_keys/keys.json"
run_install "$h_keys" "$tmp/bin-keys"
check "install exits 0 over a bound keys file" "$rc" "0"
check "the section equals the repo's" "$(jq -S '.["layout:overview-layout"]' "$h_keys/keys.json")" "$(jq -S '.["layout:overview-layout"]' "$REPO/keys.json")"
check "global keeps the person's cmd-g" "$(jq -r '.global["cmd-g"]' "$h_keys/keys.json")" "pane.split:right"
check "global keeps the person's cmd-shift-o" "$(jq -r '.global["cmd-shift-o"]' "$h_keys/keys.json")" "mod.open:overview"
check "the terminal section is untouched" "$(jq -r '.terminal["ctrl-c"]' "$h_keys/keys.json")" "x"
check "the output names the shadowed key" "$(said 'cmd-g')" "yes"
check "the first write warns about default shortcuts" "$(said 'stops adding')" "yes"
before=$(cat "$h_keys/keys.json")
run_install "$h_keys" "$tmp/bin-keys"
check "a rerun writes no keys" "$(cat "$h_keys/keys.json")" "$before"
run_install "$h_keys" "$tmp/bin-keys" --force-keys
check "--force-keys is an unknown argument" "$rc" "2"

# A bound section rewritten in another shape (same JSON, different bytes) is still
# this layout's: a rerun neither rewrites the file nor reports a bind.
h_keys_reformat=$tmp/home-keys-reformat; mkdir -p "$h_keys_reformat"
printf '{"global":{"cmd-1":"x"}}\n' > "$h_keys_reformat/keys.json"
run_install "$h_keys_reformat" "$tmp/bin-keys-reformat"
jq -c . "$h_keys_reformat/keys.json" > "$tmp/keys-compact.json"
cp "$tmp/keys-compact.json" "$h_keys_reformat/keys.json"
keys_before=$(cat "$h_keys_reformat/keys.json")
run_install "$h_keys_reformat" "$tmp/bin-keys-reformat"
check "a rerun over a reshaped section ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "a rerun leaves a reshaped keys file byte-for-byte" "$(cat "$h_keys_reformat/keys.json")" "$keys_before"
check "a rerun over an equal section binds nothing" "$(said 'keys: bound')" "no"

# Version preflight, PATH note, a line per mod check.
h_version=$tmp/home-version; mkdir -p "$h_version"
run_with "FAKE_VERSION=0.1.15" "$h_version" "$tmp/bin-version"
check "a Herdr older than 0.1.16 stops the install" "$rc" "1"
check "the stop names the found version" "$(said '0.1.15')" "yes"
check "the stop names the needed version" "$(said '0.1.16')" "yes"
check "it changes nothing" "$(ls -A "$h_version" | count)" "0"
run_with "FAKE_VERSION=QUIBBLEFROTH" "$h_version" "$tmp/bin-version"
check "an unreadable version continues" "$rc" "0"
check "an unreadable version is a note" "$(said 'version')" "yes"
check "a bin dir off PATH is a note" "$(said 'not on PATH')" "yes"

h_onpath=$tmp/home-onpath; mkdir -p "$h_onpath"
run_install "$h_onpath" "$onpath"
check "a bin dir on PATH gives no note" "$(said 'not on PATH')" "no"

h_onpath_slash=$tmp/home-onpath-slash; mkdir -p "$h_onpath_slash"
run_with "PATH=$fake:$tmp/bin-slash-on-path/:$PATH" "$h_onpath_slash" "$tmp/bin-slash-on-path"
check "a slashed on-PATH bin dir ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "a slashed on-PATH bin dir gives no note" "$(said 'not on PATH')" "no"

h_skip_check=$tmp/home-skip-check; mkdir -p "$h_skip_check"
run_install "$h_skip_check" "$tmp/bin-skip-check" --skip-check
check "--skip-check says so" "$(said 'skipping herdr-app check')" "yes"
check "--skip-check runs no checks" "$(said 'checking ')" "no"

h_flaky=$tmp/home-flaky; mkdir -p "$h_flaky"
run_with "FAKE_CHECK_FAILS=2" "$h_flaky" "$tmp/bin-flaky"
check "an install with flaky checks still exits 0" "$rc" "0"
check "each mod check prints its number" "$(printf '%s\n' "$out" | grep -c "of $total)")" "$total"
check "a failed try prints its number" "$(printf '%s\n' "$out" | grep -c 'try [0-9] of 5')" "2"
check "the closing summary stays" "$(said "checked $upstream upstream mods and $own of ours")" "yes"

h_check_fails=$tmp/home-check-fails; mkdir -p "$h_check_fails"
before=$(listing "$h_check_fails")
run_with "FAKE_CHECK_FAILS=99" "$h_check_fails" "$tmp/bin-check-fails"
check "a mod that fails every check stops the install" "$rc" "1"
check "it changes nothing" "$(listing "$h_check_fails")" "$before"

# A hook in either agent settings file counts as present.
mkdir -p "$HOME/.claude" "$HOME/.config/devin"
h_hooks_claude=$tmp/home-hooks-claude; mkdir -p "$h_hooks_claude"
cp "$REPO/hooks/claude-settings.hooks.json" "$HOME/.claude/settings.json"
run_install "$h_hooks_claude" "$tmp/bin-hooks-claude"
check "hooks in Claude's file count" "$(said 'agent settings lack')" "no"
check "the run ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
rm "$HOME/.claude/settings.json"
cp "$REPO/hooks/claude-settings.hooks.json" "$HOME/.config/devin/config.json"
h_hooks_devin=$tmp/home-hooks-devin; mkdir -p "$h_hooks_devin"
run_install "$h_hooks_devin" "$tmp/bin-hooks-devin"
check "hooks in Devin's file count" "$(said 'agent settings lack')" "no"
check "the run ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
rm "$HOME/.config/devin/config.json"
h_hooks_neither=$tmp/home-hooks-neither; mkdir -p "$h_hooks_neither"
run_install "$h_hooks_neither" "$tmp/bin-hooks-neither"
check "hooks in neither are reported" "$(said 'agent settings lack')" "yes"
check "the report names each missing entry" "$(said 'Wingman PostToolUse, Wingman')" "yes"
check "the report names the file to merge" "$(said 'settings.json')" "yes"
check "the report names the home for the hook commands" "$(said "write $h_hooks_neither in its place")" "yes"
check "the report names the Claude rule" "$(said 'add "Bash(space-log *)"')" "yes"
check "the report names the Devin rule" "$(said 'Exec(space-log)')" "yes"

printf '{"permissions":{"allow":["Bash(space-log:*)"]}}\n' > "$HOME/.claude/settings.json"
h_allow_colon=$tmp/home-allow-colon; mkdir -p "$h_allow_colon"
run_install "$h_allow_colon" "$tmp/bin-allow-colon"
check "the colon-form run ends done" "$(printf '%s\n' "$out" | tail -n 1)" "overview-layout: done"
check "a colon allow rule counts as present" "$(said 'add "Bash(space-log *)"')" "no"
rm "$HOME/.claude/settings.json"

# The two space-log hooks share a path, so each is told apart by its mode.
jq 'del(.hooks.UserPromptSubmit[] | select(.hooks[0].command | contains("remind")))' "$REPO/hooks/claude-settings.hooks.json" > "$HOME/.claude/settings.json"
h_no_remind=$tmp/home-no-remind; mkdir -p "$h_no_remind"
run_install "$h_no_remind" "$tmp/bin-no-remind"
check "a missing Board reminder hook is reported" "$(said 'lack: space-log UserPromptSubmit')" "yes"
check "the session-start hook still counts as present" "$(said 'space-log SessionStart')" "no"
rm "$HOME/.claude/settings.json"

# --uninstall names the settings entries it does not remove, and removes nothing
# from them.
h_settings_kept=$tmp/home-settings-kept; mkdir -p "$h_settings_kept"
cp "$REPO/hooks/claude-settings.hooks.json" "$HOME/.claude/settings.json"
run_install "$h_settings_kept" "$tmp/bin-settings-kept"
run_install "$h_settings_kept" "$tmp/bin-settings-kept" --uninstall --yes
check "uninstall reports the settings it leaves" "$(said 'agent settings still have')" "yes"
check "the report names a hook" "$(said 'Wingman PostToolUse')" "yes"
check "the settings file is unchanged" "$(cmp -s "$REPO/hooks/claude-settings.hooks.json" "$HOME/.claude/settings.json" && echo yes)" "yes"
rm "$HOME/.claude/settings.json"

# The optional agent-dispatch hooks are never asked for, but uninstall names them.
h_dispatch=$tmp/home-dispatch; mkdir -p "$h_dispatch"
jq -s '{hooks: (.[0].hooks * {SessionStart: (.[0].hooks.SessionStart + .[1].hooks.SessionStart), PreToolUse: (.[0].hooks.PreToolUse + .[1].hooks.PreToolUse)}), permissions: .[0].permissions}' \
  "$REPO/hooks/claude-settings.hooks.json" "$REPO/hooks/agent-dispatch.hooks.json" > "$HOME/.claude/settings.json"
run_install "$h_dispatch" "$tmp/bin-dispatch"
check "the agent-dispatch hooks are not reported missing" "$(said 'agent settings lack')" "no"
rm "$HOME/.claude/settings.json"
cp "$REPO/hooks/claude-settings.hooks.json" "$HOME/.claude/settings.json"
run_install "$h_dispatch" "$tmp/bin-dispatch"
check "without the agent-dispatch hooks nothing is reported missing" "$(said 'agent-dispatch')" "no"
jq -s '{hooks: (.[0].hooks * {SessionStart: (.[0].hooks.SessionStart + .[1].hooks.SessionStart), PreToolUse: (.[0].hooks.PreToolUse + .[1].hooks.PreToolUse)}), permissions: .[0].permissions}' \
  "$REPO/hooks/claude-settings.hooks.json" "$REPO/hooks/agent-dispatch.hooks.json" > "$HOME/.claude/settings.json"
run_install "$h_dispatch" "$tmp/bin-dispatch" --uninstall --yes
check "uninstall names the agent-dispatch hooks" "$(said 'agent-dispatch SessionStart and PreToolUse')" "yes"
rm "$HOME/.claude/settings.json"

[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
