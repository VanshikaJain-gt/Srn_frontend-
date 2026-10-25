"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" for delete/cancel/refund/reject; styles the confirm button red. */
  tone?: "danger" | "default";
}

export interface ReasonOptions extends ConfirmOptions {
  reasonLabel: string;
  reasonPlaceholder?: string;
  maxLength?: number;
}

type Pending =
  | { kind: "confirm"; options: ConfirmOptions; resolve: (ok: boolean) => void }
  | { kind: "reason"; options: ReasonOptions; resolve: (reason: string | null) => void };

/**
 * One in-page confirmation dialog for destructive actions (replaces window.confirm /
 * window.prompt). Render `dialog` once in the page, then:
 *   if (!(await confirm({ title: "Delete challenge?", tone: "danger" }))) return;
 *   const reason = await askReason({ title: "Reject activity", reasonLabel: "Reason" });
 */
export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => setPending({ kind: "confirm", options, resolve })),
    []
  );

  const askReason = useCallback(
    (options: ReasonOptions) =>
      new Promise<string | null>((resolve) => setPending({ kind: "reason", options, resolve })),
    []
  );

  const close = useCallback(
    (ok: boolean, reason = "") => {
      if (!pending) return;
      if (pending.kind === "confirm") pending.resolve(ok);
      else pending.resolve(ok ? reason : null);
      setPending(null);
    },
    [pending]
  );

  const dialog = pending ? (
    <ConfirmDialogView
      key={pending.options.title}
      pending={pending}
      onCancel={() => close(false)}
      onConfirm={(reason) => close(true, reason)}
    />
  ) : null;

  return { confirm, askReason, dialog };
}

function ConfirmDialogView({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: Pending;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const { options } = pending;
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const danger = options.tone !== "default";

  useEffect(() => {
    (pending.kind === "reason" ? reasonRef.current : cancelRef.current)?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending.kind, onCancel]);

  function submit() {
    if (pending.kind === "reason") {
      const trimmed = reason.trim();
      if (!trimmed) {
        setReasonError(`${(pending.options as ReasonOptions).reasonLabel} is required.`);
        reasonRef.current?.focus();
        return;
      }
      onConfirm(trimmed);
      return;
    }
    onConfirm("");
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 p-4 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={options.message ? "confirm-dialog-message" : undefined}
        className="w-full max-w-[28rem] rounded-3xl bg-white p-6 text-gray-900 shadow-2xl"
      >
        <h2 id="confirm-dialog-title" className="text-lg font-black">
          {options.title}
        </h2>

        {options.message && (
          <p id="confirm-dialog-message" className="mt-2 text-sm leading-6 text-gray-600">
            {options.message}
          </p>
        )}

        {pending.kind === "reason" && (
          <label className="mt-4 block">
            <span className="mb-2 block text-xs font-bold uppercase tracking-[0.12em] text-gray-500">
              {pending.options.reasonLabel}
            </span>
            <textarea
              ref={reasonRef}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError("");
              }}
              maxLength={pending.options.maxLength ?? 500}
              rows={3}
              placeholder={pending.options.reasonPlaceholder}
              aria-invalid={Boolean(reasonError)}
              className="w-full resize-none rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-orange-500"
            />
            {reasonError && (
              <span role="alert" className="mt-1 block text-xs font-semibold text-red-700">
                {reasonError}
              </span>
            )}
          </label>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-bold text-gray-700 hover:bg-gray-50"
          >
            {options.cancelLabel ?? "Keep it"}
          </button>
          <button
            type="button"
            onClick={submit}
            className={`rounded-xl px-4 py-2.5 text-sm font-bold text-white ${
              danger ? "bg-red-600 hover:bg-red-700" : "bg-orange-600 hover:bg-orange-700"
            }`}
          >
            {options.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
