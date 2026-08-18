import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Toast } from "@shopify/polaris";

type ToastState = { id: number; content: string; error: boolean };

type ToastApi = {
  showToast: (content: string, options?: { error?: boolean }) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

/**
 * Hosts the Polaris Toast for the control shell. Must be rendered inside
 * `Frame`, which is what positions the toast.
 */
export function ToastHost({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const nextId = useRef(0);

  const showToast = useCallback((content: string, options?: { error?: boolean }) => {
    if (!content) return;
    nextId.current += 1;
    setToast({ id: nextId.current, content, error: options?.error ?? false });
  }, []);

  const api = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast ? (
        <Toast
          key={toast.id}
          content={toast.content}
          error={toast.error}
          onDismiss={() => setToast(null)}
        />
      ) : null}
    </ToastContext.Provider>
  );
}

/**
 * Show a toast from any control page. Outside the shell (the login route) this
 * is a no-op rather than a crash, so pages stay reusable.
 */
export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  return context ?? NOOP_TOAST;
}

const NOOP_TOAST: ToastApi = { showToast: () => undefined };

/**
 * Control actions return `{ ok, message }`. Feed that straight in and the
 * result surfaces as a success or error toast, the Shopify Admin way, instead
 * of an inline flash div.
 */
export function useActionToast(
  actionData: { ok?: boolean; message?: string | null } | undefined,
) {
  const { showToast } = useToast();
  const lastShown = useRef<unknown>(undefined);

  useEffect(() => {
    if (!actionData?.message) return;
    if (lastShown.current === actionData) return;
    lastShown.current = actionData;
    showToast(actionData.message, { error: actionData.ok === false });
  }, [actionData, showToast]);
}
