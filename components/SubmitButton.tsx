"use client";
import { useFormStatus } from "react-dom";

export function SubmitButton({ children, pendingText, className = "primary", confirm, formAction }: {
  children: React.ReactNode; pendingText?: string; className?: string; confirm?: string;
  formAction?: (formData: FormData) => void | Promise<void>;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} formAction={formAction} formNoValidate={!!formAction}
      onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {pending ? pendingText ?? "Đang xử lý..." : children}
    </button>
  );
}
