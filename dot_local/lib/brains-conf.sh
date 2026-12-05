#!/usr/bin/env bash
# shellcheck disable=SC2034,SC2088,SC2016  # keys are read by the sourcing script; ~ and $HOME are matched as literal text
# brains-conf.sh: source it, do not run it. Reads the optional local brains config (as of 12/05/2026).
#
# File: ${BRAINS_CONF:-$HOME/.config/assistant/brains.conf}. It is local, never committed, and
# optional: when it is missing, every key below is the empty string.
# Format: KEY=VALUE lines, # comments, values may be wrapped in single or double quotes.
# A leading ~ or $HOME in a value is expanded.
#
# Keys: WORK_BRAIN_DIR SHARED_BRAIN_DIR BOOTCARD_SPRINT_FILE BOOTCARD_RADAR_FILE LEAK_WORDS
#       LEAK_SCAN_SUBDIRS
# Callers decide what an empty key means (usually: skip that feature).

brains_conf_load() {
  local conf="${BRAINS_CONF:-$HOME/.config/assistant/brains.conf}" key val
  WORK_BRAIN_DIR="" SHARED_BRAIN_DIR="" BOOTCARD_SPRINT_FILE="" BOOTCARD_RADAR_FILE=""
  LEAK_WORDS="" LEAK_SCAN_SUBDIRS=""
  [ -f "$conf" ] || return 0
  # The file is parsed, never sourced, so a stray line cannot run code.
  # "|| [ -n "$key" ]" keeps a final line that has no trailing newline.
  while IFS='=' read -r key val || [ -n "$key" ]; do
    key="${key#"${key%%[![:space:]]*}"}" # trim leading whitespace
    key="${key%"${key##*[![:space:]]}"}" # trim trailing whitespace
    case "$key" in '' | '#'*) continue ;; esac
    val="${val#"${val%%[![:space:]]*}"}"
    val="${val%"${val##*[![:space:]]}"}"
    case "$val" in
      \"*\") val="${val#\"}"; val="${val%\"}" ;;
      \'*\') val="${val#\'}"; val="${val%\'}" ;;
    esac
    # Expand only a leading ~ or $HOME, not arbitrary $(...) or other variables.
    case "$val" in
      "~") val="$HOME" ;;
      "~/"*) val="$HOME/${val#"~/"}" ;;
      '$HOME') val="$HOME" ;;
      '$HOME/'*) val="$HOME/${val#'$HOME/'}" ;;
    esac
    case "$key" in
      WORK_BRAIN_DIR | SHARED_BRAIN_DIR | BOOTCARD_SPRINT_FILE | BOOTCARD_RADAR_FILE | LEAK_WORDS | LEAK_SCAN_SUBDIRS)
        printf -v "$key" '%s' "$val" ;;
    esac
  done < "$conf"
  return 0
}
