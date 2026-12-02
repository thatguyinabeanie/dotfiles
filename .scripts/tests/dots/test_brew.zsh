# brew group: pending summary, sudo detection, partial-failure reporting.

# brew_fn 'BASH': run bash in the sandbox with common.sh and the brew group sourced.
# Sets OUT and STATUS. PATH holds only the fake bin dir and system dirs.
brew_fn() {
  OUT=$(env -i HOME=$TEST_HOME PATH=$TEST_BIN:/usr/bin:/bin /bin/bash -c '
    D=$HOME/.local/share/dots
    . $D/common.sh
    . $D/groups/brew.sh
    '"$1" 2>&1)
  STATUS=$?
}

test_brew_pending_counts() {
  brew_fn 'echo "${#_DOTS_BREW_FORMULAE[@]} ${_DOTS_BREW_FORMULAE[0]}"'
  local total=${OUT%% *} first=${OUT#* }
  fake_bin brew "case \"\$1\" in list) echo $first ;; tap) ;; esac"
  brew_fn '_dots_brew_pending'
  assert_contains $OUT "$(( total - 1 )) to install"
}

test_brew_missing_needs_sudo() {
  brew_fn '_dots_brew_pending; echo "rc=$?"; _dots_brew_needs_sudo; echo "sudo=$?"'
  assert_contains $OUT "brew not installed"
  assert_contains $OUT "rc=0"
  assert_contains $OUT "sudo=0"
}

test_brew_present_needs_no_sudo() {
  fake_bin brew 'exit 0'
  brew_fn '_dots_brew_needs_sudo; echo "sudo=$?"'
  assert_contains $OUT "sudo=1"
}

test_partial_failure_reported() {
  brew_fn 'echo "${_DOTS_BREW_FORMULAE[0]}"'
  local bad=$OUT
  # bundle check reports every formula in the Brewfile as missing, bundle
  # install fails, and `brew list X` succeeds for everything except $bad.
  fake_bin brew '
case "$1" in
  bundle)
    if [ "$2" = check ]; then
      for a in "$@"; do case "$a" in --file=*) f=${a#--file=} ;; esac; done
      sed -n "s/^brew \"\(.*\)\"/Formula \1 needs to be installed/p" "$f"
      exit 1
    fi
    exit 1 ;;
  list) [ "$2" = "'$bad'" ] && exit 1; exit 0 ;;
  tap|autoupdate) exit 0 ;;
esac'
  brew_fn '_dots_brew_install; echo "rc=$?"'
  assert_contains $OUT "✗ $bad"
  assert_contains $OUT "rc=1"
}

test_tap_homebrew_prefix_normalized() {
  # Replace the rendered tap list with one entry whose brew listing differs.
  fake_bin brew 'case "$1" in list) ;; tap) echo atlassian/acli ;; esac'
  brew_fn '_DOTS_BREW_TAPS=(atlassian/homebrew-acli); _DOTS_BREW_FORMULAE=(); _DOTS_BREW_REMOVED=()
    _dots_brew_pending; echo "rc=$?"'
  assert_contains $OUT "rc=1"
  assert_not_contains $OUT "taps to add"
}

test_pending_survives_failing_brew_under_set_e() {
  fake_bin brew 'exit 1'
  brew_fn 'set -e; _dots_brew_pending; echo "alive rc=$?"'
  assert_contains $OUT "alive rc=0"
}

test_needs_sudo_when_autoupdate_unconfigured() {
  fake_bin brew '[ "$1" = autoupdate ] && echo "Autoupdate is not configured"; exit 0'
  brew_fn '_DOTS_BREW_AUTOUPDATE_SUDO=1; _dots_brew_needs_sudo; echo "sudo=$?"'
  assert_contains $OUT "sudo=0"
  brew_fn '_DOTS_BREW_AUTOUPDATE_SUDO=0; _dots_brew_needs_sudo; echo "sudo=$?"'
  assert_contains $OUT "sudo=1"
}

test_removal_sets_changed() {
  # Fake brew: formula "old" is installed until uninstalled (marker file).
  fake_bin brew '
case "$1" in
  list) [ -e "$HOME/gone" ] || echo old; exit 0 ;;
  uninstall) touch "$HOME/gone"; exit 0 ;;
  *) exit 0 ;;
esac'
  brew_fn '_DOTS_BREW_TAPS=(); _DOTS_BREW_FORMULAE=(); _DOTS_BREW_REMOVED=(old); DOTS_CHANGED=0
    _dots_brew_install >/dev/null; echo "changed=$DOTS_CHANGED"'
  assert_contains $OUT "changed=1"
}
