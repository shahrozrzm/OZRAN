"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "./button";
import { Dialog, DialogContent } from "./dialog";

type Question = { text: string; /** Name of the button that goes on, in the words of the button pressed before. */ action?: string; danger?: boolean };
type Ask = (q: Question) => Promise<boolean>;

const ConfirmContext = createContext<Ask | null>(null);

/**
 * The site's own "are you sure?". The browser's confirm() is not usable here: in the browser inside a wallet app it may
 * answer "no" without showing anything, and then the button that asked does nothing at all (BUG-098).
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("ui");
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const waiting = useRef<((yes: boolean) => void) | null>(null);
  const answer = useCallback((yes: boolean) => {
    setOpen(false); // the text stays while the window fades out
    waiting.current?.(yes);
    waiting.current = null;
  }, []);
  const ask = useCallback<Ask>((q) => new Promise((resolve) => {
    waiting.current?.(false); // a newer question replaces the one before
    waiting.current = resolve;
    setQuestion(q);
    setOpen(true);
  }), []);
  useEffect(() => () => { waiting.current?.(false); waiting.current = null; }, []);
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && answer(false)}>
        <DialogContent title={t("confirmTitle")} description={<span className="whitespace-pre-line">{question?.text}</span>} className="sm:max-w-md" data-testid="confirm-dialog">
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => answer(false)} data-testid="confirm-no">{t("cancel")}</Button>
            <Button variant={question?.danger ? "danger" : "metal"} onClick={() => answer(true)} data-testid="confirm-yes">{question?.action ?? t("confirm")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </ConfirmContext.Provider>
  );
}

/** `if (!(await confirm({ text }))) return;` */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm must be used inside ConfirmProvider");
  return ask;
}
