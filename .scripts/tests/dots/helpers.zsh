# Test helpers for dots.sh. Sourced by run.zsh.
# Assertions exit the calling subshell, so each test runs in its own ( ).

REPO_ROOT=${REPO_ROOT:-${0:A:h:h:h:h}}

# dots_render [DEST]: render dot_local/share/dots/**/*.tmpl into DEST
# (default $TEST_HOME/.local/share/dots). Uses the real source-state data
# because it runs from the repo; output lives under $TMPDIR, never in the repo.
dots_render() {
  local dest=${1:-$TEST_HOME/.local/share/dots} src rel out
  local base=$REPO_ROOT/dot_local/share/dots
  for src in ${(f)"$(find $base -type f -name '*.tmpl')"}; do
    rel=${src#$base/}
    out=$dest/${${rel:h}/#./}/${${rel:t}#executable_}
    out=${out//\/\//\/}
    out=${out%.tmpl}
    mkdir -p ${out:h}
    (cd $REPO_ROOT && chezmoi execute-template < $src) > $out || { print "render failed: $src"; exit 1 }
    if [[ ${rel:t} == executable_* ]]; then chmod +x $out; fi
  done
}

# test_setup: fresh fake HOME, shim dir, and overrides file for one test.
test_setup() {
  TEST_HOME=$(mktemp -d "${TMPDIR:-/tmp}/dots-home.XXXXXX")
  TEST_BIN=$TEST_HOME/bin
  mkdir -p $TEST_BIN $TEST_HOME/.local/share
  cp -R $DOTS_RENDER_CACHE $TEST_HOME/.local/share/dots
  DOTS_TEST_OVERRIDES=$TEST_HOME/overrides.sh
  : > $DOTS_TEST_OVERRIDES
}

# fake_bin NAME 'BODY': executable shim in $TEST_BIN.
fake_bin() {
  print -r -- "#!/bin/bash"$'\n'"$2" > $TEST_BIN/$1
  chmod +x $TEST_BIN/$1
}

# dots_override 'BASH': append bash that dots.sh sources last, e.g.
#   dots_override '_dots_npm_pending() { echo "1 to install"; return 0; }'
dots_override() {
  print -r -- "$1" >> $DOTS_TEST_OVERRIDES
}

# dots_run ARGS...: run dots.sh in the sandbox. Sets OUT and STATUS.
# DOTS_SERIAL defaults to 1 (unset), so groups run one at a time with their
# output on the terminal and tests can assert on it. To exercise the parallel
# lanes, set it empty for the call: `DOTS_SERIAL= dots_run install casks npm`.
# stdin is /dev/null so the sudo pause reads EOF (counts as skip) instead of
# hanging the test run waiting for a keypress.
dots_run() {
  OUT=$(env -i HOME=$TEST_HOME PATH=$TEST_BIN:/usr/bin:/bin \
    DOTS_TEST_OVERRIDES=$DOTS_TEST_OVERRIDES DOTS_SERIAL="${DOTS_SERIAL-1}" \
    /bin/bash $TEST_HOME/.local/share/dots/dots.sh "$@" 2>&1 </dev/null)
  STATUS=$?
}

assert_contains() {
  (( $# == 2 )) || { print "FAIL: assert_contains needs 2 args (quote the haystack), got $#"; exit 1 }
  [[ $1 == *"$2"* ]] || { print "FAIL: expected to contain: $2"$'\n'"got: $1"; exit 1 }
}

assert_not_contains() {
  (( $# == 2 )) || { print "FAIL: assert_not_contains needs 2 args (quote the haystack), got $#"; exit 1 }
  [[ $1 != *"$2"* ]] || { print "FAIL: expected NOT to contain: $2"$'\n'"got: $1"; exit 1 }
}

assert_status() {
  [[ $STATUS == $1 ]] || { print "FAIL: expected exit $1, got $STATUS"$'\n'"output: $OUT"; exit 1 }
}
