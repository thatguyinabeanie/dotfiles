# dots-install: install the packages that `chezmoi apply` reports as missing.

# Usage: dots-install [group...]   (no args installs every pending group)
#        dots-install --check      (list what is pending, install nothing)
dots-install() {
  if [ "${1:-}" = "--check" ]; then
    bash "$HOME/.local/share/dots/dots.sh" check
  else
    bash "$HOME/.local/share/dots/dots.sh" install "$@"
  fi
}
