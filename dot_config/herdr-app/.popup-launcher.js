// Shared launcher for the popup-* mods: the desktop-app port of the herdr TUI's
// `type = "popup"` key commands (dot_config/herdr/config.toml.tmpl).
//
// Why a mod per popup: the app has no "run a program in a popup" command, and
// `mod.open` takes only a mod name (no props), so each key opens its own tiny
// mod. That mod starts a core terminal, peeks it over the tab, then closes itself.
//
// Why terminal.peek and not openOverlay({layout: {terminal}}): tested live on
// 12/10/2026, a peek takes the keyboard and closes when the program exits (like
// the TUI popup), and it has a close button. A dialog overlay with a terminal
// block left the keyboard in the pane underneath. A peek's size is the app's own.
//
// Why this file is inlined: the app refuses imports from outside a mod's own
// folder ("resolves outside the application directory"), so each
// mods/popup-*/main.js.tmpl pulls this in with chezmoi's `include`. The leading
// dot keeps chezmoi from deploying this file on its own.

import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, hc, home, notify, props, run, terminals } from "herdr";

// cmd: a shell command line, run through a zsh login shell so PATH matches a
// normal terminal (mise shims, Homebrew) even when the app was started from Finder.
function popup(cmd) {
  return class Popup extends View {
    init(_props, cx) {
      if (checking()) return;
      cx.spawn(async (cx) => {
        const self = props()?.overlay;
        try {
          // --no-parent: the popup is not a sub-agent of whatever has focus.
          // --rm: nothing is left behind once the program exits.
          // No herdr.space/tab labels, so it never shows up as a tab.
          const r = await hc(["run", "--bg", "--json", "--no-parent", "--rm",
            "--cwd", focused()?.cwd || home(), "--", "/bin/zsh", "-lc", cmd]);
          const address = r.code === 0 ? JSON.parse(r.stdout).address : null;
          if (!address) throw new Error(r.stderr.trim() || "hc run gave no terminal address");
          // hc returns before the app has seen the new terminal, and peeking
          // too early fails with "no running terminal". Wait up to 5 s for it.
          for (let i = 0; i < 100 && !terminals().some((t) => t.address === address); i++) await cx.sleep(50);
          // Close this (empty) launcher overlay first: closing it after the peek
          // hands the keyboard back to the pane underneath (tested 12/10/2026).
          if (self) closeOverlay(self);
          run("terminal.peek", { terminal: address });
        } catch (e) {
          if (self) closeOverlay(self);
          notify({ title: "Popup failed", body: String(e?.message ?? e), level: "error" });
        }
      });
    }

    render() {
      return div();
    }
  };
}
