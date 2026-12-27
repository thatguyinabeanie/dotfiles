# Render-time warnings and cached network name checks in validate.sh.

# validate_render_with EXTRA_YAML: render validate.sh from a copy of the source dir that has
# one extra data file, and install it into the sandbox. The copy lives under $TEST_HOME,
# never in the repo (a nested .chezmoidata would shadow the real one).
validate_render_with() {
  local src=$TEST_HOME/src
  mkdir -p $src
  rsync -a --exclude .git --exclude .superpowers --exclude node_modules \
    --exclude .worktrees --exclude .claude $REPO_ROOT/ $src/
  print -r -- "$1" > $src/.chezmoidata/zz-test-extra.yaml
  chezmoi execute-template --source $src \
    < $REPO_ROOT/dot_local/share/dots/validate.sh.tmpl \
    > $TEST_HOME/.local/share/dots/validate.sh || { print "render failed"; exit 1 }
}

# validate_seed_resolved [NAME...]: mark every rendered name as resolved except the given
# names, so a test controls exactly which lookups run (lookups are capped per run).
validate_seed_resolved() {
  local state=$TEST_HOME/.local/state/dots entry rest
  mkdir -p $state
  local names=${${(M)${(f)"$(<$TEST_HOME/.local/share/dots/validate.sh)"}:#_DOTS_VALIDATE_NAMES=*}#*=\"}
  names=${names%\"}
  for entry in ${=names}; do
    rest=${entry#*:}
    (( ${argv[(Ie)${rest#*:}]} )) && continue
    print -r -- "${rest%%:*} ${rest#*:}" >> $state/resolved
  done
}

# Stub every group so `check` output holds only validation lines, and make the
# reachability probe succeed.
validate_stub_groups() {
  local g
  fake_bin curl 'exit 0'
  for g in brew casks emulators mise cargo npm pip go gem bun; do
    dots_override "_dots_${g}_pending() { return 1; }"
  done
}

test_tombstone_alias_warns() {
  validate_render_with 'dev_tools:
  - name: cursor
    installer: [brew_cask]
    install: false'
  validate_stub_groups
  validate_seed_resolved cursor
  # Homebrew resolves the old cask name to its renamed token.
  fake_bin brew 'for n; do :; done
if [ "$n" = cursor ]; then n=grok-build-app; fi
echo "{\"casks\":[{\"token\":\"$n\"}]}"'
  dots_run check
  assert_contains $OUT "tombstone 'cursor' resolves to active 'grok-build-app'"
  assert_contains $OUT "cask 'cursor' was renamed to 'grok-build-app'"
}

test_resolved_cache_skips_lookup() {
  validate_stub_groups
  validate_seed_resolved
  local tool
  for tool in brew npm mise curl; do
    # `mise bin-paths` is dots.sh loading the global toolset at startup, not a lookup.
    fake_bin $tool "[ \"\$1\" = bin-paths ] && exit 0; echo \$0 \"\$@\" >> $TEST_HOME/calls.log; exit 1"
  done
  dots_run check
  assert_status 0
  [[ ! -s $TEST_HOME/calls.log ]] || { print "FAIL: lookups ran: $(<$TEST_HOME/calls.log)"; exit 1 }
}

test_warned_name_is_not_cached() {
  validate_render_with 'dev_tools:
  - name: no-such-cask-xyz
    installer: [brew_cask]'
  validate_stub_groups
  validate_seed_resolved no-such-cask-xyz
  fake_bin brew 'echo "Error: No available formula or cask with the name" >&2; exit 1'
  dots_run check
  assert_contains $OUT "brew_cask: 'no-such-cask-xyz' not found"
  ! grep -Fxq "brew_cask no-such-cask-xyz" $TEST_HOME/.local/state/dots/resolved 2>/dev/null
}

test_clean_name_is_cached() {
  validate_render_with 'dev_tools:
  - name: fine-cask-xyz
    installer: [brew_cask]'
  validate_stub_groups
  validate_seed_resolved fine-cask-xyz
  fake_bin brew 'for n; do :; done
echo "{\"casks\":[{\"token\":\"$n\"}]}"'
  dots_run check
  assert_not_contains $OUT "fine-cask-xyz"
  grep -Fxq "brew_cask fine-cask-xyz" $TEST_HOME/.local/state/dots/resolved
}

test_static_duplicate_warns() {
  validate_render_with 'dev_tools:
  - name: zzdup
    installer: [cargo]
  - name: zzdup
    installer: [cargo, npm]'
  validate_stub_groups
  dots_run check
  assert_contains $OUT "duplicate: cargo: 'zzdup' is active more than once"
  assert_not_contains $OUT "duplicate: npm: 'zzdup'"
}

test_static_tombstone_clash_warns() {
  validate_render_with 'dev_tools:
  - name: zzclash
    installer: [cargo]
  - name: zzclash
    installer: [cargo]
    install: false'
  validate_stub_groups
  dots_run check
  assert_contains $OUT "cargo: 'zzclash' is both install:false and active"
}

test_offline_skips_silently() {
  validate_render_with 'dev_tools:
  - name: offline-cask-xyz
    installer: [brew_cask]'
  validate_stub_groups
  fake_bin curl 'exit 1'
  fake_bin brew "echo \"\$@\" >> $TEST_HOME/calls.log; exit 1"
  dots_run check
  assert_status 0
  assert_not_contains $OUT "not found"
  assert_not_contains $OUT "renamed"
  assert_not_contains $OUT "more names"
  [[ ! -s $TEST_HOME/calls.log ]] || { print "FAIL: brew was called"; exit 1 }
}

test_unknown_failure_is_silent_and_uncached() {
  validate_render_with 'dev_tools:
  - name: flaky-cask-xyz
    installer: [brew_cask]'
  validate_stub_groups
  validate_seed_resolved flaky-cask-xyz
  # A failure that is not a clear "not found" (here: a network error) is unknown.
  fake_bin brew 'echo "curl: (6) Could not resolve host" >&2; exit 1'
  dots_run check
  assert_not_contains $OUT "flaky-cask-xyz"
  ! grep -Fq "flaky-cask-xyz" $TEST_HOME/.local/state/dots/resolved $TEST_HOME/.local/state/dots/warned 2>/dev/null
}

test_warned_cached_with_ttl() {
  validate_render_with 'dev_tools:
  - name: ttl-cask-xyz
    installer: [brew_cask]'
  validate_stub_groups
  validate_seed_resolved ttl-cask-xyz
  fake_bin brew "echo \"\$@\" >> $TEST_HOME/calls.log; echo 'Error: No available cask' >&2; exit 1"
  dots_run check
  assert_contains $OUT "brew_cask: 'ttl-cask-xyz' not found"
  # Second run inside the TTL re-prints the warning without a lookup.
  dots_run check
  assert_contains $OUT "brew_cask: 'ttl-cask-xyz' not found"
  [[ $(wc -l < $TEST_HOME/calls.log) -eq 1 ]] || { print "FAIL: expected 1 lookup, got: $(<$TEST_HOME/calls.log)"; exit 1 }
  # A stale entry (epoch 1000) is dropped and looked up again.
  print -r -- "1000 brew_cask ttl-cask-xyz ⚠️ brew_cask: 'ttl-cask-xyz' not found" \
    > $TEST_HOME/.local/state/dots/warned
  dots_run check
  assert_contains $OUT "brew_cask: 'ttl-cask-xyz' not found"
  [[ $(wc -l < $TEST_HOME/calls.log) -eq 2 ]] || { print "FAIL: expected 2 lookups, got: $(<$TEST_HOME/calls.log)"; exit 1 }
}

test_lookup_cap() {
  local i yaml='dev_tools:'
  local -a ours
  for i in {01..25}; do
    yaml+=$'\n'"  - name: capcask$i"$'\n'"    installer: [brew_cask]"
    ours+=capcask$i
  done
  validate_render_with $yaml
  validate_stub_groups
  validate_seed_resolved $ours
  fake_bin brew "echo \"\$@\" >> $TEST_HOME/calls.log
for n; do :; done
echo \"{\\\"casks\\\":[{\\\"token\\\":\\\"\$n\\\"}]}\""
  dots_run check
  assert_contains $OUT "… 5 more names not checked yet"
  [[ $(wc -l < $TEST_HOME/calls.log) -eq 20 ]] || { print "FAIL: expected 20 lookups, got $(wc -l < $TEST_HOME/calls.log)"; exit 1 }
}

test_first_run_writes_baseline_without_lookups() {
  validate_stub_groups
  # No resolved cache yet: nothing may be looked up and nothing printed.
  local tool
  for tool in brew npm mise curl; do
    # `mise bin-paths` is dots.sh loading the global toolset at startup, not a lookup.
    fake_bin $tool "[ \"\$1\" = bin-paths ] && exit 0; echo \$0 \"\$@\" >> $TEST_HOME/calls.log; exit 1"
  done
  dots_run check
  assert_status 0
  [[ ! -s $TEST_HOME/calls.log ]] || { print "FAIL: lookups ran: $(<$TEST_HOME/calls.log)"; exit 1 }
  assert_not_contains $OUT "not checked yet"
  local names n
  names=${${(M)${(f)"$(<$TEST_HOME/.local/share/dots/validate.sh)"}:#_DOTS_VALIDATE_NAMES=*}#*=\"}
  names=${names%\"}
  [[ -n $names ]] || { print "FAIL: no rendered names"; exit 1 }
  for n in ${=names}; do
    n=${n#*:}
    grep -Fxq "${n%%:*} ${n#*:}" $TEST_HOME/.local/state/dots/resolved || { print "FAIL: $n missing from baseline"; exit 1 }
  done
}
