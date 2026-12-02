# mise group: pending summary.

test_mise_pending_from_missing() {
  fake_bin mise 'if [ "$1 $2" = "ls --missing" ]; then printf "node 22\nbun latest\n"; fi'
  dots_run check
  assert_status 0
  assert_contains $OUT "mise: 2 to install"
}

test_mise_missing_binary() {
  dots_run check
  assert_status 0
  assert_contains $OUT "mise: mise not installed"
}
