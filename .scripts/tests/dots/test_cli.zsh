# CLI behavior of dots.sh with every group stubbed.

# Replace every group with the Task 1 stub so these tests keep working once
# the real group files land.
stub_all_groups() {
  local g s
  for g in brew casks emulators mise cargo npm pip go gem bun; do
    s=1; [[ $g == casks ]] && s=0
    dots_override "_dots_${g}_pending() { return 1; }; _dots_${g}_install() { return 0; }; _dots_${g}_needs_sudo() { return $s; }"
  done
  # validation is Task 6's business; keep its output out of CLI assertions
  dots_override '_dots_validate_static() { return 0; }; _dots_validate_network() { return 0; }'
}


test_status_all_clean() {
  stub_all_groups
  dots_run status
  assert_status 0
  assert_contains "$OUT" "✅ All packages installed"
}

test_status_lists_pending_in_order() {
  stub_all_groups
  dots_override '_dots_npm_pending() { echo "1 to install"; return 0; }'
  dots_override '_dots_casks_pending() { echo "2 to install"; return 0; }'
  dots_run status
  assert_status 0
  assert_contains "$OUT" "📦 Not installed yet: casks 🔑, npm"
  assert_contains "$OUT" "▶ dots-install casks npm"
}

test_unknown_group_rejected() {
  stub_all_groups
  dots_run install caskz
  assert_status 2
  assert_contains "$OUT" "Unknown group: caskz"
  assert_contains "$OUT" "Valid groups: brew casks emulators mise cargo npm pip go gem bun"
}

test_install_orders_groups() {
  stub_all_groups
  local g
  for g in brew npm; do
    dots_override "_dots_${g}_install() { echo $g; }"
  done
  dots_run install npm brew
  assert_status 0
  [[ $OUT == *brew*npm* ]] || { print "FAIL: brew should print before npm: $OUT"; exit 1 }
}

test_install_no_args_only_pending() {
  stub_all_groups
  local g
  for g in brew casks emulators mise cargo npm pip go gem bun; do
    dots_override "_dots_${g}_install() { echo ran-$g; }"
  done
  dots_override '_dots_npm_pending() { echo "1 to install"; return 0; }'
  dots_run install
  assert_status 0
  assert_contains "$OUT" "ran-npm"
  assert_not_contains "$OUT" "ran-brew"
  assert_not_contains "$OUT" "ran-casks"
}

test_reapply_only_when_changed() {
  stub_all_groups
  local marker=$TEST_HOME/applied
  fake_bin chezmoi "touch $marker"
  dots_override '_dots_npm_pending() { echo "1"; return 0; }'
  dots_override '_dots_npm_install() { return 0; }'
  dots_run install
  [[ ! -e $marker ]] || { print "FAIL: chezmoi apply ran without a change"; exit 1 }
  dots_override '_dots_npm_install() { DOTS_CHANGED=1; return 0; }'
  dots_run install
  [[ -e $marker ]] || { print "FAIL: chezmoi apply did not run after a change"; exit 1 }
}

test_pending_when_manager_missing() {
  stub_all_groups
  # Group stubs must never exit the calling shell.
  local out
  out=$(HOME=$TEST_HOME bash -c '
    D=$HOME/.local/share/dots
    . $D/common.sh
    for f in $D/groups/*.sh; do . "$f"; done
    for g in "${DOTS_GROUPS[@]}"; do ( _dots_${g}_pending ) >/dev/null; done
    echo still-alive')
  assert_contains "$out" "still-alive"
}
