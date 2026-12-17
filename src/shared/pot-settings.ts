export const potLimits = {
  capacity: { min: 2, max: 4 },
  rounds: { min: 1, max: 5 },
  handSize: { max: 7 },
} as const;

export const drawnCardPolicies = ["keep", "remove"] as const;

export type DrawnCardPolicy = (typeof drawnCardPolicies)[number];

export type PotSettings = {
  capacity: number;
  rounds: number;
  handSize: number;
  drawnCards: DrawnCardPolicy;
};

// 開始されない鍋を削除するまでの時間。画面の案内と Worker のアラームで同じ値を使う
export const waitingTimeoutMinutes = 30;

// 奉行にだけ返す、鍋の設定と招待トークン
export type HostView = PotSettings & { role: "host"; inviteToken: string };

// 奉行以外の参加者に返す。招待トークンと、ほかの参加者の情報は含めない
export type MemberView = {
  role: "member";
  nickname: string;
  hostName: string;
  capacity: number;
  memberCount: number;
};

export type PotView = HostView | MemberView;

export const inviteStatuses = ["open", "full", "started"] as const;

export type InviteStatus = (typeof inviteStatuses)[number];

// 招待トークンを知っている人に返す。ほかの参加者の名前は含めない
export type InviteView = {
  potId: string;
  hostName: string;
  capacity: number;
  memberCount: number;
  status: InviteStatus;
};

// 招待トークン（16バイトの乱数の base64url 22文字と、署名11文字）の形式。Worker が DO を呼ぶ前の検査に使う
export const inviteTokenPattern = /^[\w-]{33}$/;

export type PotSettingsField = "capacity" | "rounds" | "handSize" | "drawnCards";

export type PotSettingsErrors = Partial<Record<PotSettingsField, "outOfRange">>;

const inRange = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

export function parsePotSettings(
  input: PotSettings,
): { settings: PotSettings } | { errors: PotSettingsErrors } {
  const errors: PotSettingsErrors = {};
  if (!inRange(input.capacity, potLimits.capacity.min, potLimits.capacity.max)) {
    errors.capacity = "outOfRange";
  }
  if (!inRange(input.rounds, potLimits.rounds.min, potLimits.rounds.max)) {
    errors.rounds = "outOfRange";
  }
  // 持ち込み枚数の下限をラウンド数にするのは、1ラウンドで各人の手札から1枚ずつ引かれるため。
  // ラウンド数が範囲外のときは下限が決まらないので、枚数は上限だけ見る
  const handSizeMin = errors.rounds ? 1 : input.rounds;
  if (!inRange(input.handSize, handSizeMin, potLimits.handSize.max)) {
    errors.handSize = "outOfRange";
  }
  if (!drawnCardPolicies.includes(input.drawnCards)) {
    errors.drawnCards = "outOfRange";
  }
  return Object.keys(errors).length > 0
    ? { errors }
    : {
        // 入力をそのまま返さないのは、余分なキーが紛れても、鍋の設定に入らないため
        settings: {
          capacity: input.capacity,
          rounds: input.rounds,
          handSize: input.handSize,
          drawnCards: input.drawnCards,
        },
      };
}
