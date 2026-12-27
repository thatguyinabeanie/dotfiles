# Lane scheduling in dots.sh. Every group is stubbed.
# Run dots.sh with the given stdin line. Unlike dots_run it leaves DOTS_SERIAL
# unset (parallel by default) unless the caller exports it.
_run_with_stdin() {
  local input=$1; shift
  print -r -- "$input" | env -i HOME=$TEST_HOME PATH=$TEST_BIN:/usr/bin:/bin \
    DOTS_TEST_OVERRIDES=$DOTS_TEST_OVERRIDES ${DOTS_SERIAL+DOTS_SERIAL=$DOTS_SERIAL} ${DOTS_HEARTBEAT+DOTS_HEARTBEAT=$DOTS_HEARTBEAT} \
    /bin/bash $TEST_HOME/.local/share/dots/dots.sh "$@" 2>&1
}


_prun() { OUT=$(_run_with_stdin '' "$@"); STATUS=$?; }

# Stub every group as a no-op that never needs sudo, then let tests override.
_stub_groups() {
  local g
  for g in brew casks emulators mise cargo npm pip go gem bun; do
    dots_override "_dots_${g}_install() { return 0; }"
    dots_override "_dots_${g}_needs_sudo() { return 1; }"
    dots_override "_dots_${g}_pending() { return 1; }"
  done
  # brew counts as installed unless a test removes this shim.
  fake_bin brew 'exit 0'
}

_sleepy_stubs() {
  _stub_groups
  dots_override "_dots_npm_install() { sleep 1; echo npm >> $TEST_HOME/done; }"
  dots_override "_dots_casks_install() { sleep 1; echo casks >> $TEST_HOME/done; }"
}

_now() { python3 -c 'import time; print(time.time())'; }

test_lanes_run_concurrently() {
  _sleepy_stubs
  local t0=$(_now)
  _prun install casks npm
  local elapsed=$(( $(_now) - t0 ))
  assert_status 0
  (( elapsed < 2 )) || { print "FAIL: took ${elapsed}s, lanes not concurrent"; exit 1 }
  assert_contains "$(<$TEST_HOME/done)" npm
  assert_contains "$(<$TEST_HOME/done)" casks
}

test_serial_mode() {
  _sleepy_stubs
  local t0=$(_now)
  OUT=$(DOTS_SERIAL=1 _run_with_stdin '' install casks npm)
  STATUS=$?
  local elapsed=$(( $(_now) - t0 ))
  assert_status 0
  (( elapsed >= 2 )) || { print "FAIL: took ${elapsed}s, serial mode ran concurrently"; exit 1 }
}

test_lane_order_kept() {
  _stub_groups
  local f=$TEST_HOME/times g
  dots_override "_dots_brew_install() { echo brew-start >> $f; sleep 1; echo brew-end >> $f; }"
  dots_override "_dots_casks_install() { echo casks-start >> $f; }"
  dots_override "_dots_mise_install() { echo mise-start >> $f; sleep 1; echo mise-end >> $f; }"
  for g in cargo npm; do
    dots_override "_dots_${g}_install() { echo $g-start >> $f; }"
  done
  _prun install brew casks mise cargo npm
  assert_status 0
  local order=$(awk '{print $1}' $f | tr '\n' ' ')
  # brew runs alone first: nothing else starts until it ends.
  [[ $order == brew-start\ brew-end* ]] || { print "FAIL: brew should run alone first: $order"; exit 1 }
  # After brew, mise gates the language groups.
  [[ ${order/mise-end*cargo-start/} != $order ]] || { print "FAIL: cargo started before mise ended: $order"; exit 1 }
  [[ ${order/mise-end*npm-start/} != $order ]] || { print "FAIL: npm started before mise ended: $order"; exit 1 }
  # casks runs beside the mise lane, not after it.
  [[ ${order/casks-start*mise-end/} != $order ]] || { print "FAIL: casks waited for mise: $order"; exit 1 }
}

test_sudo_prompt_before_parallel() {
  _stub_groups
  dots_override '_dots_casks_needs_sudo() { return 0; }'
  fake_bin sudo '[ "$1" = -n ] && exit 1; exit 0'
  OUT=$(_run_with_stdin '' install casks npm)
  local before=${OUT%%✓*}
  assert_contains "$before" "may need sudo"
}

test_changed_marker_reapply() {
  _stub_groups
  local marker=$TEST_HOME/applied
  fake_bin chezmoi "touch $marker"
  _prun install npm
  [[ ! -e $marker ]] || { print "FAIL: chezmoi ran with no changed marker"; exit 1 }
  dots_override '_dots_npm_install() { DOTS_CHANGED=1; }'
  _prun install npm
  [[ -e $marker ]] || { print "FAIL: chezmoi did not run after a changed marker"; exit 1 }
  # Markers are cleared after the re-apply.
  [[ -z $(ls $TEST_HOME/.local/state/dots/changed) ]] || { print "FAIL: markers not cleared"; exit 1 }
}

test_failed_group_reported_with_log() {
  _stub_groups
  dots_override '_dots_npm_install() { echo boom; return 1; }'
  _prun install npm
  assert_status 1
  assert_contains "$OUT" "✗ npm ("
  assert_contains "$OUT" "see ~/.local/state/dots/logs/npm.log)"
  assert_contains "$OUT" "⚠️ Finished in"
  assert_contains "$OUT" "not done: npm"
  assert_contains "$(<$TEST_HOME/.local/state/dots/logs/npm.log)" boom
}

test_failed_brew_with_brew_present_still_runs_casks() {
  _stub_groups
  dots_override '_dots_brew_install() { return 1; }'
  dots_override "_dots_casks_install() { echo ran > $TEST_HOME/casks-ran; }"
  _prun install brew casks
  assert_status 1
  [[ -e $TEST_HOME/casks-ran ]] || { print "FAIL: casks skipped though brew is present"; exit 1 }
  assert_not_contains "$OUT" "⏭"
}

test_dependents_skipped_when_brew_missing() {
  _stub_groups
  rm $TEST_BIN/brew
  dots_override '_dots_brew_install() { return 1; }'
  dots_override "_dots_casks_install() { echo ran > $TEST_HOME/casks-ran; }"
  _prun install brew casks npm
  assert_status 1
  assert_contains "$OUT" "⏭ casks skipped (brew missing)"
  [[ ! -e $TEST_HOME/casks-ran ]] || { print "FAIL: casks ran with brew missing"; exit 1 }
  assert_contains "$OUT" "✓ npm"
}

test_failed_mise_with_runtimes_present_still_runs_languages() {
  _stub_groups
  dots_override '_dots_mise_install() { return 1; }'
  dots_override "_dots_npm_install() { echo ran > $TEST_HOME/npm-ran; }"
  _prun install mise npm
  assert_status 1
  [[ -e $TEST_HOME/npm-ran ]] || { print "FAIL: npm skipped though node is present"; exit 1 }
}

test_dependents_skipped_when_runtime_missing() {
  _stub_groups
  local g
  dots_override '_dots_mise_install() { return 1; }'
  for g in cargo npm pip go gem bun; do
    dots_override "_dots_${g}_pending() { echo 'rt not installed (run after mise)'; return 0; }"
    dots_override "_dots_${g}_install() { echo ran > $TEST_HOME/$g-ran; }"
  done
  _prun install mise cargo npm pip go gem bun casks
  assert_status 1
  for g in cargo npm pip go gem bun; do
    assert_contains "$OUT" "⏭ $g skipped (rt missing)"
    [[ ! -e $TEST_HOME/$g-ran ]] || { print "FAIL: $g ran with its runtime missing"; exit 1 }
  done
  assert_contains "$OUT" "✓ casks"
}

test_serial_failure_has_no_log_hint() {
  _stub_groups
  dots_override '_dots_npm_install() { return 1; }'
  mkdir -p $TEST_HOME/.local/state/dots/logs
  : > $TEST_HOME/.local/state/dots/logs/npm.log   # stale log from an earlier run
  OUT=$(DOTS_SERIAL=1 _run_with_stdin '' install npm)
  assert_contains "$OUT" "✗ npm"
  assert_not_contains "$OUT" "see "
}

test_sigint_cleans_up() {
  _stub_groups
  local marker=$(( RANDOM % 9000 + 1000 ))
  dots_override "_dots_npm_install() { sleep 7${marker}; }"
  dots_override "_dots_brew_install() { sleep 8${marker}; }"
  # A non-interactive shell starts `&` jobs with SIGINT ignored, and bash can't
  # trap a signal that was ignored on entry. Reset it so this behaves like Ctrl-C.
  env -i HOME=$TEST_HOME PATH=$TEST_BIN:/usr/bin:/bin \
    DOTS_TEST_OVERRIDES=$DOTS_TEST_OVERRIDES \
    /usr/bin/perl -e '$SIG{INT}="DEFAULT"; exec @ARGV' \
    /bin/bash $TEST_HOME/.local/share/dots/dots.sh install casks npm \
    >$TEST_HOME/int.out 2>&1 </dev/null &
  local pid=$!
  sleep 1.5
  pgrep -f "sleep 7$marker" >/dev/null || { print "FAIL: stub never started: $(<$TEST_HOME/int.out) $(<$TEST_HOME/.local/state/dots/logs/npm.log)"; kill $pid; exit 1 }
  kill -INT $pid
  wait $pid
  local rc=$?
  sleep 0.5
  if pgrep -f "sleep [78]$marker" >/dev/null; then
    pkill -f "sleep [78]$marker"
    print "FAIL: stub processes survived SIGINT"; exit 1
  fi
  (( rc == 130 )) || { print "FAIL: exit $rc, expected 130"; exit 1 }
  assert_contains "$(<$TEST_HOME/int.out)" "⛔ Interrupted"
}

# Interrupt right around a group boundary (fast first group, long second group)
# and make sure no process from either lane survives.
test_sigint_race_between_groups() {
  _stub_groups
  local marker=$(( RANDOM % 9000 + 1000 )) i pid off
  dots_override "_dots_brew_install() { sleep 0.1; }"
  dots_override "_dots_mise_install() { sleep 0.1; }"
  dots_override "_dots_casks_install() { sleep 6${marker}; }"
  dots_override "_dots_npm_install() { sleep 7${marker}; }"
  for i in {1..25}; do
    env -i HOME=$TEST_HOME PATH=$TEST_BIN:/usr/bin:/bin \
      DOTS_TEST_OVERRIDES=$DOTS_TEST_OVERRIDES \
      /usr/bin/perl -e '$SIG{INT}="DEFAULT"; exec @ARGV' \
      /bin/bash $TEST_HOME/.local/share/dots/dots.sh install brew casks mise npm \
      >/dev/null 2>&1 </dev/null &
    pid=$!
    off=$(printf '0.%03d' $(( RANDOM % 300 + 80 )))
    sleep $off
    kill -INT $pid 2>/dev/null
    wait $pid 2>/dev/null
    sleep 0.2
    if pgrep -f "sleep [67]$marker" >/dev/null; then
      pkill -f "sleep [67]$marker"
      print "FAIL: survivors after interrupt at +${off}s (iteration $i)"; exit 1
    fi
  done
}

# Live feedback: header, start line, per-package lines relayed with the group
# name, then the group's counts. Package lines must come before the group's ✓.
test_progress_relays_package_lines() {
  _stub_groups
  dots_override '_dots_go_pending() { echo "2 to install"; return 0; }'
  dots_override '_dots_go_install() { echo "  ✓ gopls"; sleep 1; echo "  ✗ goimports"; echo noise; return 0; }'
  _prun install
  assert_status 0
  assert_contains "$OUT" "📦 Installing: go (2 to install)"
  assert_contains "$OUT" "▶ go: 2 to install"
  assert_contains "$OUT" "  go ✓ gopls"
  assert_contains "$OUT" "  go ✗ goimports"
  assert_not_contains "$OUT" "noise"
  assert_contains "$OUT" "✓ go (1 ok, 1 failed, "
  assert_contains "$OUT" "🎉 Finished in"
  [[ $OUT == *"go ✗ goimports"*"✓ go ("* ]] || { print "FAIL: group line printed before its packages: $OUT"; exit 1 }
}

test_progress_heartbeat_names_running_group() {
  _stub_groups
  dots_override '_dots_npm_pending() { echo "1 to install"; return 0; }'
  dots_override '_dots_npm_install() { sleep 3; return 0; }'
  DOTS_HEARTBEAT=1 _prun install
  assert_contains "$OUT" "⏳ still working: npm ("
}

test_install_nothing_pending_says_so() {
  _stub_groups
  _prun install
  assert_status 0
  assert_contains "$OUT" "✅ Nothing to install"
}
