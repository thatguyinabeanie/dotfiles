-- Smart navigation that adapts to your terminal multiplexer
-- Detects a TMUX environment and loads the appropriate plugin
--
-- Behavior:
--   - In tmux: Loads vim-tmux-navigator for seamless tmux+nvim navigation
--   - In none: No plugin loaded, Ctrl+h/j/k/l work for nvim splits only

local in_tmux = vim.env.TMUX ~= nil

return {
  -- TMUX: vim-tmux-navigator
  {
    "christoomey/vim-tmux-navigator",
    enabled = in_tmux,
    lazy = false,
    cmd = {
      "TmuxNavigateLeft",
      "TmuxNavigateDown",
      "TmuxNavigateUp",
      "TmuxNavigateRight",
      "TmuxNavigatePrevious",
    },
    keys = {
      { "<c-h>", "<cmd><C-U>TmuxNavigateLeft<cr>", desc = "Navigate left" },
      { "<c-j>", "<cmd><C-U>TmuxNavigateDown<cr>", desc = "Navigate down" },
      { "<c-k>", "<cmd><C-U>TmuxNavigateUp<cr>", desc = "Navigate up" },
      { "<c-l>", "<cmd><C-U>TmuxNavigateRight<cr>", desc = "Navigate right" },
      { "<c-\\>", "<cmd><C-U>TmuxNavigatePrevious<cr>", desc = "Navigate previous" },
    },
  },
}
