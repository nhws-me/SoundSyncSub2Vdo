import { create } from "zustand";

export type ToastKind = "ok" | "err" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
}

/** Errors linger longer: they are the ones worth reading twice. */
const TOAST_MS: Record<ToastKind, number> = { ok: 4000, info: 4000, err: 7000 };

interface ToastState {
  toasts: Toast[];
  push: (message: string, kind?: ToastKind, action?: ToastAction) => void;
  dismiss: (id: number) => void;
}

let nextId = 0;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: (message, kind = "info", action) => {
    const id = ++nextId;
    set((s) => ({ toasts: [...s.toasts, { id, kind, message, action }] }));
    const ms = action ? Math.max(TOAST_MS[kind], 6500) : TOAST_MS[kind];
    setTimeout(
      () => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      ms,
    );
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Imperative handle for non-component code (pipelines, boot checks). */
export const toast = {
  ok: (message: string, action?: ToastAction) =>
    useToasts.getState().push(message, "ok", action),
  err: (message: string, action?: ToastAction) =>
    useToasts.getState().push(message, "err", action),
  info: (message: string, action?: ToastAction) =>
    useToasts.getState().push(message, "info", action),
};
