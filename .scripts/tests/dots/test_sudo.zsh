# Up-front sudo pause in dots.sh install.
# Run dots.sh with the given stdin line. Unlike dots_run it leaves DOTS_SERIAL
# unset (parallel by default) unless the caller exports it.
_run_with_stdin() {
  local input=$1; shift
  print -r -- "$input" | env -i HOME=$TEST_HOME PATH=$TEST_BIN:/usr/bin:/bin \
    DOTS_TEST_OVERRIDES=$DOTS_TEST_OVERRIDES ${DOTS_SERIAL+DOTS_SERIAL=$DOTS_SERIAL} \
    /bin/bash $TEST_HOME/.local/share/dots/dots.sh "$@" 2>&1
}


test_skip_casks_continues() {
  local g
  for g in brew casks emulators mise cargo npm pip go gem bun; do
    dots_override "_dots_${g}_install() { return 0; }"
    dots_override "_dots_${g}_needs_sudo() { return 1; }"
    dots_override "_dots_${g}_pending() { return 1; }"
  done
  dots_override '_dots_casks_needs_sudo() { return 0; }'
  dots_override '_dots_casks_pending() { echo "2 to install"; return 0; }'
  dots_override "_dots_npm_install() { echo npm ran > $TEST_HOME/npm-ran; }"
  fake_bin sudo '[ "$1" = -n ] && exit 1; exit 0'
  OUT=$(_run_with_stdin 's' install casks npm)
  STATUS=$?
  assert_status 1
  assert_contains "$(<$TEST_HOME/npm-ran)" "npm ran"
  assert_contains "$OUT" "🔑 casks may need sudo. Request it now, then press Enter (s to skip casks)"
  dots_run status
  assert_contains "$OUT" "casks"
}

test_sudo_prompt_once() {
  local g slog=$TEST_HOME/sudo.log
  for g in brew casks emulators mise cargo npm pip go gem bun; do
    dots_override "_dots_${g}_install() { return 0; }"
    dots_override "_dots_${g}_needs_sudo() { return 1; }"
  done
  dots_override '_dots_brew_needs_sudo() { return 0; }'
  dots_override '_dots_casks_needs_sudo() { return 0; }'
  fake_bin brew 'exit 0'
  fake_bin sudo "echo \"\$*\" >> $slog; [ \"\$1\" = -n ] && exit 1; exit 0"
  OUT=$(_run_with_stdin '' install brew casks)
  STATUS=$?
  assert_status 0
  [[ $(grep -cx -- "-v" $slog) == 1 ]] || { print "FAIL: sudo -v count: $(command cat $slog)"; exit 1 }
  assert_contains "$OUT" "brew, casks may need sudo"
}
