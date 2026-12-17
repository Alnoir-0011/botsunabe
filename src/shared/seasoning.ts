export const seasoningIds = ["plain", "junkApp", "soloDev", "kids", "miniGame", "tool"] as const;

export type SeasoningId = (typeof seasoningIds)[number];

export const seasoningLabels: Record<SeasoningId, string> = {
  plain: "素焼き（味付けなし）",
  junkApp: "クソアプリ",
  soloDev: "本気の個人開発",
  kids: "子ども向け",
  miniGame: "3分で遊べるミニゲーム",
  tool: "ツール",
};

export const isSeasoningId = (value: string): value is SeasoningId =>
  (seasoningIds as readonly string[]).includes(value);
