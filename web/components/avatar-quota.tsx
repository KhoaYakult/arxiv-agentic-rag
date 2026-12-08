import { User } from "lucide-react";
import type { Me } from "@/lib/types";

const CIRC = 113.1; // chu vi vong r=18 (2*pi*18)

// Noi dung nut tai khoan: anh/chu cai dau + vong quota (con bao nhieu cau hom nay).
// Khong co vong khi me null (chua tai) hoac admin (asks_left null = khong gioi han).
// Ten truy cap (aria-label) do nut cha dat; component nay chi la hinh.
export function AvatarQuota({ me }: { me: Me | null }) {
  const q = me?.quota ?? null;
  const showRing = q !== null && q.asks_left !== null && q.asks_limit != null;
  const frac = showRing && q.asks_limit! > 0 ? Math.min(1, Math.max(0, q.asks_left! / q.asks_limit!)) : 0;
  return (
    <span className="relative block size-10">
      {showRing && (
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" className="absolute inset-0 -rotate-90">
          <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(239,230,210,.12)" strokeWidth="2.5" />
          <circle
            data-testid="quota-ring"
            cx="20"
            cy="20"
            r="18"
            fill="none"
            stroke="#d9b86c"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC * (1 - frac)}
            style={{ transition: "stroke-dashoffset var(--t-long) var(--ease)" }}
          />
        </svg>
      )}
      <span className="absolute inset-[5px] grid place-items-center overflow-hidden rounded-full bg-[#2a4637] text-[13px] font-semibold text-[#efe6d2]">
        {me?.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={me.avatar_url} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />
        ) : me ? (
          (me.name || me.email)[0]?.toUpperCase()
        ) : (
          <User data-placeholder className="size-4" aria-hidden="true" />
        )}
      </span>
    </span>
  );
}
