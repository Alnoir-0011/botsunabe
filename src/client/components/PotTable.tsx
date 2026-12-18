import type { PotMemberView } from "../../shared/pot-view.ts";
import { firstGrapheme } from "../lib/firstGrapheme.ts";
import { type SeatPosition, seatMembers } from "../lib/seatLayout.ts";

// detail は名前の下（上下の席では右）に添える短い文。done は、引き終わった印（アイコンのチェックと、読み上げ用の文）
export type SeatInfo = { detail?: string; done?: boolean; doneLabel?: string };

const defaultDoneLabel = "引き終わった";

// Tailwind は、組み立てた文字列のクラス名を拾えないため、すべて書き出す
const avatarClass = {
  host: "bg-seat-host text-seat-host-ink",
  1: "bg-seat-1 text-panel-ink",
  2: "bg-seat-2 text-panel-ink",
  3: "bg-seat-3 text-panel-ink",
} as const;

// 左右の席は、パネルの端までの幅が狭いので、長い名前は折り返す。折り返さないと、パネルの外へはみ出る
const seatClass: Record<SeatPosition, { place: string; label: string }> = {
  top: { place: "left-1/2 top-[12.09%]", label: "bottom-full mb-2 w-72 text-center" },
  left: {
    place: "left-[10.77%] top-[48.6%]",
    label: "top-full mt-2 w-16 break-all text-center",
  },
  right: {
    place: "left-[89.23%] top-[48.6%]",
    label: "top-full mt-2 w-16 break-all text-center",
  },
  bottom: { place: "left-1/2 top-[86.51%]", label: "top-full mt-3 w-72 text-center" },
};

function seatName(member: PotMemberView) {
  return `${member.isMe ? "あなた" : member.nickname}${member.isHost ? "（奉行）" : ""}`;
}

function DoneBadge({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-seat-3 text-panel-ink ring-2 ring-panel"
    >
      <svg
        viewBox="0 0 16 16"
        className="size-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      >
        <title>{label}</title>
        <path d="M3 8.5l3.2 3.2L13 5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function Seat({
  member,
  position,
  info,
}: {
  member: PotMemberView;
  position: SeatPosition;
  info: SeatInfo;
}) {
  const side = position === "left" || position === "right";
  const doneLabel = info.doneLabel ?? defaultDoneLabel;
  const color = member.isHost ? avatarClass.host : avatarClass[(member.seat % 4) as 1 | 2 | 3];
  return (
    <li
      data-position={position}
      data-seat={member.seat}
      className={`absolute size-10 -translate-x-1/2 -translate-y-1/2 ${seatClass[position].place}`}
    >
      <span
        aria-hidden="true"
        className={`flex size-10 items-center justify-center rounded-full text-base font-bold ${color}`}
      >
        {firstGrapheme(member.nickname)}
      </span>
      {info.done && <DoneBadge label={doneLabel} />}
      <span
        className={`absolute left-1/2 -translate-x-1/2 text-xs text-panel-ink ${seatClass[position].label}`}
      >
        <span>{seatName(member)}</span>
        {info.done && <span className="sr-only">、{doneLabel}</span>}
        {info.detail !== undefined && (
          <span className={side ? "block text-panel-muted" : "ml-2"}>{info.detail}</span>
        )}
      </span>
    </li>
  );
}

// 文字に panel-ink を使うのは、ダークで surface や ink が入れ替わっても、固定色のイラストの上で読めるため
export function PotTable({
  members,
  seatInfo,
  illustration = "/waiting-table.svg",
}: {
  members: PotMemberView[];
  seatInfo: (member: PotMemberView) => SeatInfo;
  // 待合は、ふたをした鍋。札を引く段階は、ふたを開けて札が入った鍋
  illustration?: "/waiting-table.svg" | "/draw-table.svg";
}) {
  return (
    <div className="relative mx-auto mt-3 aspect-[390/430] w-full max-w-[390px] overflow-hidden rounded-3xl bg-panel">
      <img
        src={illustration}
        alt=""
        width="390"
        height="430"
        className="absolute inset-0 size-full"
      />
      <ul aria-label="参加者" className="absolute inset-0">
        {seatMembers(members).map(({ member, position }) => (
          <Seat key={member.seat} member={member} position={position} info={seatInfo(member)} />
        ))}
      </ul>
    </div>
  );
}
