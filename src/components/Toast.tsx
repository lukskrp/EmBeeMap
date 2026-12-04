// Transient toast (bottom-right): one-line confirmations that dismiss themselves.
// Pure view state — outside the undo journal.
import { useEffect } from "react";
import { useProject } from "../store";

export default function Toast() {
  const toast = useProject((s) => s.toast);
  const dismissToast = useProject((s) => s.dismissToast);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(dismissToast, 5000);
    return () => clearTimeout(t);
  }, [toast, dismissToast]);
  if (!toast) return null;
  return (
    <div
      key={toast.id}
      onClick={dismissToast}
      title="click to dismiss"
      style={{
        position: "fixed", right: 16, bottom: 16, zIndex: 60, cursor: "pointer",
        background: "rgba(30,41,59,.95)", border: "1px solid #3b82f6", borderRadius: 8,
        padding: "8px 12px", fontSize: 13, color: "#e5e7eb", boxShadow: "0 4px 16px rgba(0,0,0,.5)"
      }}
    >
      {toast.text}
    </div>
  );
}
