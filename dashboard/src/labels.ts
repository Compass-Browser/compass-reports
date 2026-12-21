// Readable names for the ping's fields (schema/v1.json). A field missing
// here shows its key, so a new one is never hidden.

import type { Platform } from "./api";

export const PLATFORM: Record<Platform, string> = {
  mac: "macOS",
  windows: "Windows",
  linux: "Linux",
  android: "Android",
  ios: "iOS",
};

// Fixed per platform, so a platform keeps its color in every chart.
export const PLATFORM_COLOR: Record<Platform, string> = {
  mac: "#3b82f6",
  windows: "#14b8a6",
  linux: "#f59e0b",
  android: "#22c55e",
  ios: "#a855f7",
};

// For values that aren't platforms (AI providers, themes…), in order.
export const PALETTE = ["#3b82f6", "#f59e0b", "#a855f7", "#14b8a6", "#ef4444", "#22c55e", "#ec4899", "#64748b"];

export const CHANNEL_COLOR: Record<string, string> = { stable: "#22c55e", beta: "#3b82f6", canary: "#f59e0b" };
export const channel = (c: string) => c.charAt(0).toUpperCase() + c.slice(1);

const FIELD: Record<string, string> = {
  spaces: "Spaces",
  profiles: "Profiles",
  boosts: "Boosts",
  peek_opens: "Peek opened",
  command_bar_opens: "Command bar opened",
  ai_sidebar_opens: "AI sidebar opened",
  split_view_opens: "Split view opened",
  little_window_opens: "Little window opened",
  translations: "Pages translated",
  sync_enabled: "Sync on",
  adblock_enabled: "Ad blocking on",
  default_browser: "Default browser",
  reader_opens: "Reader opened",
  find_opens: "Find in page",
  tab_switcher_uses: "Tab switcher",
  pip_opens: "Picture in picture",
  screenshots: "Screenshots",
  text_from_image: "Text from image",
  drm_plays: "Protected video plays",
  ai_messages: "AI messages",
  command_bar_answers: "Command bar answers",
  tidy_today_runs: "Tidy Today",
  ai_tab_names: "AI tab names",
  mcp_calls: "MCP calls",
  ai_provider: "AI provider",
  ai_memory: "AI memory on",
  mcp_enabled: "MCP clients allowed",
  god_mode: "God mode on",
  toolbar_shown: "Toolbar shown",
  translucent: "Translucent windows",
  theme: "Appearance",
  sidebar_side: "Sidebar side",
  auto_archive_hours: "Auto-archive after (hours)",
  link_routing_rules: "Link routing rules",
  live_folders: "Live folders",
  opens: "Settings opened",
};

export const PANE: Record<string, string> = {
  you: "You",
  profiles: "Profiles",
  design: "Design",
  tabs: "Tabs",
  ai: "AI",
  shortcuts: "Shortcuts",
  extensions: "Extensions",
  privacy: "Privacy",
  passwords: "Passwords",
  system: "System",
};

const VALUE: Record<string, string> = {
  none: "None",
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Gemini",
  compatible: "OpenAI-compatible",
  claude_code: "Claude Code",
  system: "System",
  light: "Light",
  dark: "Dark",
  left: "Left",
  right: "Right",
  "": "Not sent",
};

export function field(name: string): string {
  const pane = /^(panes|changes)\.(.+)$/.exec(name);
  if (pane) return `${PANE[pane[2]] ?? pane[2]} ${pane[1] === "panes" ? "opened" : "changed"}`;
  return FIELD[name] ?? name;
}

export const value = (v: string) => VALUE[v] ?? v;

export const n = (x: unknown, digits = 0) =>
  (Number(x) || 0).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "–");
