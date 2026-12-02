#!/usr/bin/env zsh
# Usage: zsh .scripts/tests/dots/run.zsh [test_file.zsh ...]
# Runs every test_*.zsh when given no args. Exits non-zero on any failure.

HERE=${0:A:h}
export REPO_ROOT=${HERE:h:h:h}
source $HERE/helpers.zsh

DOTS_RENDER_CACHE=$(mktemp -d "${TMPDIR:-/tmp}/dots-render.XXXXXX")
trap 'rm -rf $DOTS_RENDER_CACHE ${TMPDIR:-/tmp}/dots-home.*(N)' EXIT
dots_render $DOTS_RENDER_CACHE || exit 1

files=("$@")
(( $#files )) || files=(${HERE}/test_*.zsh(:t))

pass=0 fail=0
for f in $files; do
  source $HERE/${f:t}
  for t in ${(k)functions[(I)test_*]}; do
    [[ $t == test_setup ]] && continue
    if ( test_setup; $t ); then
      print "ok   $f $t"; (( pass++ ))
    else
      print "FAIL $f $t"; (( fail++ ))
    fi
    unfunction $t
  done
done
print "passed=$pass failed=$fail"
(( fail == 0 ))
