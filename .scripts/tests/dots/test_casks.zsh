# casks group: pending summary and install behavior (brew faked).

test_casks_pending_counts() {
  # Everything wanted is "installed" except nothing, then an empty list.
  fake_bin brew 'if [[ "$1 $2 $3" == "list --cask -1" ]]; then echo ghostty; fi'
  dots_run check
  assert_status 0
  assert_contains $OUT "casks"
  assert_contains $OUT "to install"
}

test_casks_pending_no_brew() {
  dots_run check
  assert_contains $OUT "casks"
  assert_contains $OUT "brew not installed"
}

test_casks_pending_one_brew_call() {
  local log=$TEST_HOME/brew.log
  fake_bin brew "echo \"\$*\" >> $log; echo ghostty"
  dots_run check
  [[ $(grep -c '^list --cask -1$' $log) == 1 ]] || { print "FAIL: expected one list call"; command cat $log; exit 1 }
}

test_casks_install_reports_failure() {
  # bundle check reports one missing cask; install leaves it missing.
  fake_bin brew 'case "$1" in
  bundle) if [[ "$2" == check ]]; then echo "Cask ghostty needs to be installed or updated."; fi ;;
  list) exit 1 ;;
esac'
  # dots.sh pauses for sudo before casks; a ticket that is already valid skips the pause.
  fake_bin sudo 'exit 0'
  dots_run install casks
  assert_status 1
  assert_contains $OUT "ghostty"
}

test_alias_tombstone_not_removed() {
  # brew follows renames: `list --cask cursor` succeeds because it is grok-build-app.
  # The removal check must compare exact names against the -1 listing instead.
  fake_bin brew "echo \"\$*\" >> $TEST_HOME/brew.log
case \"\$1\" in
  list) if [[ \"\$2 \$3\" == '--cask -1' ]]; then echo grok-build-app; else exit 0; fi ;;
  uninstall) exit 0 ;;
esac"
  fake_bin sudo 'exit 0'
  dots_override '_dots_casks_removed() { echo cursor; }'
  dots_run install casks
  grep -q '^list --cask -1' $TEST_HOME/brew.log || { print "FAIL: install did not run"; exit 1 }
  ! grep -q '^uninstall' $TEST_HOME/brew.log || { print "FAIL: tombstone alias uninstalled"; command cat $TEST_HOME/brew.log; exit 1 }
}
