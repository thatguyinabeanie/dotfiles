-- luacheck: globals rex
-- Rex config migrated from tmux (prefix ctrl+a) and WezTerm.
-- Herdr and zellij were left out by decision; ghostty and kitty had nothing to write.

-- tmux: send-prefix, so programs that use ctrl+a still receive it
rex.bind("ctrl+a>ctrl+a", "pane.send_key", { key = "ctrl+a" })

-- tmux: config and sessions
rex.bind("ctrl+a>r", "client.config.reload")
rex.bind("ctrl+a>shift+s", "session.switch")

-- tmux: tabs (tmux windows)
rex.bind("ctrl+a>c", "client.tab.new")
rex.bind("ctrl+a>ctrl+e", "client.tab.new")
rex.bind("ctrl+a>shift+r", "client.tab.rename")

-- tmux: panes
rex.bind("ctrl+a>shift+'", "pane.split", { direction = "down" })
rex.bind("ctrl+a>shift+\\", "pane.split", { direction = "right" })
rex.bind("ctrl+a>\\", "pane.split", { direction = "right" })
rex.bind("ctrl+a>h", "pane.focus", { direction = "left" })
rex.bind("ctrl+a>j", "pane.focus", { direction = "down" })
rex.bind("ctrl+a>k", "pane.focus", { direction = "up" })
rex.bind("ctrl+a>l", "pane.focus", { direction = "right" })
rex.bind("ctrl+a>shift+x", "pane.close")
rex.bind("ctrl+a>x", "pane.move", { direction = "down" })
rex.bind("ctrl+a>z", "pane.zoom")

-- WezTerm: cmd+t opens a new window (replaces Rex's new-tab default)
rex.bind("cmd+t", "client.window.new")
