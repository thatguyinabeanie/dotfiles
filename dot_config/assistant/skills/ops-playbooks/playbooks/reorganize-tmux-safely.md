### Reorganize tmux safely

**You own moving, renaming, or consolidating tmux sessions and windows without losing a single pane, and without
disturbing other Claude sessions or the `ghostty` session.**

1. List the pane IDs of everything that must survive, and the target session and window names (see
   `~/.local/share/obsidian/03-areas/assistant/tmux Naming.md`). Check session names with `tmux list-sessions` before
   using one. Target panes by ID (`%NNN`) and windows by ID (`@N`), never by position like `:1.2`.
2. Snapshot first, outside the repo, in the scratchpad:
   `tmux list-panes -a -F '#{pane_id} #{pane_current_command} #{pane_current_path}' | sort > "$OUT/tmux-before.txt"`.
3. Create the destination with a throwaway window, move the live window in, then drop the throwaway, because killing a
   session's last window destroys the session and every pane in it. Run
   `tmux new-session -d -s <target> -c "$HOME/source" -n _placeholder`, then
   `ph=$(tmux display-message -p -t "<target>:_placeholder" '#{window_id}')`, then
   `tmux move-window -s "$(tmux display-message -p -t %<PANE> '#{window_id}')" -t "<target>:"`, then
   `tmux kill-window -t "$ph"` only after the real window is in.
4. Renumber with `tmux move-window -r -t "<session>:"` for each session.
5. Rename windows by window ID, and kill only windows whose pane is idle (`#{pane_current_command}` is `zsh`).
6. Switch the client with `tmux switch-client -t <target>`. To see what the user is viewing, use
   `tmux list-clients -F '#{client_session}'`.
7. Save with tmux-resurrect: `bash <path>/tmux-resurrect/scripts/save.sh quiet`. Find the path first, since the
   transcript tried `~/.config/tmux/plugins/...` and `~/.tmux/plugins/...`. Use `/usr/bin/find` for any search, because
   `find` is shadowed in Claude's shell. To test for tmux, use `[ -n "$TMUX" ] && echo set || echo unset`, since
   `${TMUX:-unset}` is blocked by a hook.
8. Proof. Run each check and state the result. (a) Take the snapshot after into `"$OUT/tmux-after.txt"`, then
   `comm -23 <(cut -d' ' -f1 "$OUT/tmux-before.txt") <(cut -d' ' -f1 "$OUT/tmux-after.txt")` prints nothing, so every
   pane ID survived. (b) `tmux list-sessions -F '#{session_name}'` still includes `ghostty`. (c)
   `tmux list-windows -a -F '#{session_name}:#{window_index} #{window_name} (#{window_panes})'` matches the intended
   layout. (d) The session you are in still answers: `tmux display -p -t "$TMUX_PANE" '#{session_name}:#{window_name}'`.

**Reply:** the empty `comm` result, whether `ghostty` is still listed, the final window layout, and your own session and
window name.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Reorganize tmux Safely.md
(as of December 5, 2026)
