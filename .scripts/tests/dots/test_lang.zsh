# Pending counts for the language groups. Package lists are overridden so the
# tests do not depend on what .chezmoidata currently declares; each fake
# manager lists one of two configured packages, so "1 to install" is expected.

test_cargo_pending_counts() {
  dots_override '_DOTS_CARGO_PACKAGES=(alpha beta)'
  fake_bin mise 'exit 0'
  fake_bin cargo 'printf "alpha v1.0.0:\n    alpha\n"'
  dots_run check
  assert_status 0
  assert_contains $OUT "cargo: 1 to install"
}

test_npm_pending_counts() {
  # A scoped package must be found one directory level down.
  dots_override '_DOTS_NPM_PACKAGES=(alpha @scope/beta gamma)'
  mkdir -p $TEST_HOME/npmroot/alpha $TEST_HOME/npmroot/@scope/beta
  fake_bin mise 'exit 0'
  fake_bin npm "echo $TEST_HOME/npmroot"
  dots_run check
  assert_status 0
  assert_contains $OUT "npm: 1 to install"
}

test_checks_use_global_toolset() {
  # Run from a project dir: mise must resolve from $HOME, and the global
  # runtimes must come first on PATH, so neither a project's pinned node nor
  # Homebrew's node decides what counts as installed.
  fake_bin mise '[ "$1" = bin-paths ] && echo "$PWD/globalbin"; exit 0'
  dots_override '_dots_npm_pending() { echo "first=${PATH%%:*}"; return 0; }'
  local here=$PWD
  cd $TEST_BIN
  dots_run check
  cd $here
  # Compare the sandbox dir name: TMPDIR's trailing slash doubles a `/`.
  [[ $OUT == *"npm: first="*"/${TEST_HOME:t}/globalbin"$'\n'* ]] || { print "FAIL: global runtimes not first on PATH: $OUT"; exit 1 }
}

test_npm_waits_for_node() {
  dots_override '_DOTS_NPM_PACKAGES=(alpha)'
  fake_bin mise 'exit 1'
  dots_run check
  assert_status 0
  assert_contains $OUT "node not installed (run after mise)"
}

test_pip_pending_counts() {
  # pip lists names in their own case, with _ or -; both sides are normalized.
  dots_override '_DOTS_PIP_PACKAGES=(alpha-pkg beta)'
  fake_bin mise 'exit 0'
  fake_bin pip 'printf "Alpha_Pkg==1.0\n"'
  dots_run check
  assert_status 0
  assert_contains $OUT "pip: 1 to install"
}

test_go_pending_counts() {
  dots_override '_DOTS_GO_PACKAGES=(example.com/x/alpha@latest example.com/x/beta@latest)'
  mkdir -p $TEST_HOME/gobin
  touch $TEST_HOME/gobin/alpha
  fake_bin mise 'exit 0'
  fake_bin go "case \"\$2\" in GOBIN) echo $TEST_HOME/gobin ;; GOPATH) echo $TEST_HOME/gopath ;; esac"
  dots_run check
  assert_status 0
  assert_contains $OUT "go: 1 to install"
}

test_gem_pending_counts() {
  dots_override '_DOTS_GEM_PACKAGES=(alpha beta)'
  fake_bin mise 'exit 0'
  fake_bin gem 'printf "alpha\nzzz\n"'
  dots_run check
  assert_status 0
  assert_contains $OUT "gem: 1 to install"
}

test_bun_pending_counts() {
  dots_override '_DOTS_BUN_PACKAGES=(alpha @scope/beta gamma)'
  fake_bin bun 'printf "/home/x/.bun/install/global node_modules (2)\n├── alpha@1.0.0\n└── @scope/beta@2.1.0\n"'
  dots_run check
  assert_status 0
  assert_contains $OUT "bun: 1 to install"
}

test_nothing_pending_when_all_installed() {
  dots_override '_DOTS_GEM_PACKAGES=(alpha)'
  fake_bin mise 'exit 0'
  fake_bin gem 'printf "alpha\n"'
  dots_run check
  assert_not_contains $OUT "gem:"
}

# A REMOVE name that is still installed counts as work even when nothing is missing.
test_npm_pending_counts_removals() {
  dots_override '_DOTS_NPM_PACKAGES=(alpha)'
  dots_override '_DOTS_NPM_REMOVE=(old)'
  mkdir -p $TEST_HOME/npmroot/alpha $TEST_HOME/npmroot/old
  fake_bin mise 'exit 0'
  fake_bin npm "echo $TEST_HOME/npmroot"
  dots_run check
  assert_status 0
  assert_contains $OUT "npm: 1 to remove"
  assert_not_contains $OUT "npm: 1 to install"
}

test_cargo_pending_counts_removals() {
  dots_override '_DOTS_CARGO_PACKAGES=(alpha beta)'
  dots_override '_DOTS_CARGO_REMOVE=(old gone)'
  fake_bin mise 'exit 0'
  fake_bin cargo 'printf "alpha v1.0.0:\n    alpha\nold v2.0.0:\n    old\n"'
  dots_run check
  assert_status 0
  assert_contains $OUT "cargo: 1 to install, 1 to remove"
}

test_gem_pending_counts_removals() {
  dots_override '_DOTS_GEM_PACKAGES=(alpha)'
  dots_override '_DOTS_GEM_REMOVE=(old)'
  fake_bin mise 'exit 0'
  fake_bin gem 'printf "alpha\nold\n"'
  dots_run check
  assert_contains $OUT "gem: 1 to remove"
}

test_pending_silent_when_both_empty() {
  local g
  for g in CARGO NPM PIP GO GEM BUN; do
    dots_override "_DOTS_${g}_PACKAGES=()"
    dots_override "_DOTS_${g}_REMOVE=()"
  done
  dots_run check
  assert_status 0
  for g in cargo npm pip go gem bun; do
    assert_not_contains $OUT "$g:"
  done
}
