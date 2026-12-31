"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { useMe } from "@/components/me-context";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/client-api";
import { isGroqKey } from "@/lib/validate";

// Mo hop thoai "Khoa Groq cua toi" tu bat ky dau (menu, o hoi, dong bao loi). null = server chua bat tinh nang.
const Ctx = createContext<(() => void) | null>(null);
export const useOwnKeyDialog = () => useContext(Ctx);

export function OwnKeyProvider({ children }: { children: React.ReactNode }) {
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  return (
    <Ctx.Provider value={me?.own_keys_enabled ? show : null}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="theme-library max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-[520px]">
          <DialogTitle className="font-literata text-[20px] font-medium">Khoá Groq của tôi</DialogTitle>
          <DialogDescription className="text-[14px] leading-relaxed text-muted-foreground">
            Groq là dịch vụ AI viết câu trả lời. Gắn khoá miễn phí của riêng bạn thì app không giới hạn số câu mỗi ngày, chỉ còn hạn mức Groq đặt cho khoá đó.
          </DialogDescription>
          {/* Dong hop thoai la go ca form: khoa dang go do khong nam lai trong trang. */}
          <OwnKeyForm />
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}

function OwnKeyForm() {
  const { me, refresh } = useMe();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const last4 = me?.groq_key?.last4;

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
      await refresh();
      setKey("");
      setDone(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 text-[14px] leading-relaxed">
      {last4 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-card px-3.5 py-2.5">
          <span>
            Đang dùng khoá <span className="font-mono">gsk_…{last4}</span>
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(api.deleteGroqKey, "Đã xoá khoá. Từ giờ bạn dùng lượt miễn phí của app.")}
            className="press min-h-11 rounded-[6px] px-2.5 text-destructive hover:bg-accent disabled:opacity-40 md:min-h-8"
          >
            Xoá khoá
          </button>
        </div>
      )}
      <ol className="list-decimal space-y-1 pl-5">
        <li>
          Mở{" "}
          <a
            href="https://console.groq.com/keys"
            target="_blank"
            rel="noopener noreferrer"
            className="text-jade underline underline-offset-2"
          >
            console.groq.com/keys
          </a>{" "}
          và đăng nhập, dùng tài khoản Google cũng được.
        </li>
        <li>Bấm “Create API Key” và đặt tên bất kỳ.</li>
        <li>
          Chép khoá bắt đầu bằng <span className="font-mono">gsk_</span>. Groq chỉ hiện khoá một lần.
        </li>
        <li>Dán vào ô dưới đây.</li>
      </ol>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value = key.trim();
          if (!isGroqKey(value)) {
            setDone(null);
            setError("Khoá Groq bắt đầu bằng gsk_ và dài hơn 20 ký tự. Hãy chép lại cả khoá.");
            return;
          }
          void run(() => api.saveGroqKey(value), "Đã gắn khoá. Câu hỏi tiếp theo sẽ dùng khoá này.");
        }}
        className="flex flex-col gap-2"
      >
        <label htmlFor="groq-key" className="font-medium">{last4 ? "Thay bằng khoá khác" : "Khoá Groq"}</label>
        <div className="flex gap-2">
          <input
            id="groq-key"
            type="password"
            value={key}
            onChange={(e) => {
              setError(null);
              setKey(e.target.value);
            }}
            // Khong phai mat khau: dung de trinh duyet / trinh quan ly mat khau luu lai.
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            spellCheck={false}
            placeholder="gsk_…"
            className="h-11 min-w-0 flex-1 rounded-[6px] border border-border-strong bg-background px-2.5 font-mono text-[16px] sm:h-10 sm:text-[14px]"
          />
          <button
            type="submit"
            disabled={busy || !key.trim()}
            className="press h-11 shrink-0 rounded-[6px] bg-primary px-3.5 font-medium text-primary-foreground disabled:opacity-40 sm:h-10"
          >
            {busy ? "Đang lưu…" : "Gắn khoá"}
          </button>
        </div>
        {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
        <p role="status" className="text-[13px] text-jade empty:hidden">{done}</p>
      </form>
      <p className="text-[13px] text-faint">
        Khoá được mã hoá trước khi lưu và không hiện lại cho ai. Xoá ở đây thì app thôi dùng khoá; muốn huỷ hẳn, hãy xoá cả trên trang của Groq.
      </p>
    </div>
  );
}
