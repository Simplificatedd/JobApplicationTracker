import type { ReactNode } from "react";

// Shared by the Add and Edit job forms so their field labels stay the same (#382).
// Pass htmlFor (the control's id) for a dropdown: a dropdown inside its <label>
// adds its selected option to its name, e.g. "Status Awaiting Response" (#331).
export function Field({
  children,
  className = "",
  htmlFor,
  label,
  required = false,
}: {
  children: ReactNode;
  className?: string;
  htmlFor?: string;
  label: string;
  required?: boolean;
}) {
  const text = (
    <>
      {label}
      {required ? <span className="text-destructive">*</span> : null}
    </>
  );
  const textClass = "mb-1.5 flex items-center gap-1 text-sm font-medium text-foreground";
  if (htmlFor) {
    return (
      <div className={`block ${className}`}>
        <label className={textClass} htmlFor={htmlFor}>{text}</label>
        {children}
      </div>
    );
  }
  return (
    <label className={`block ${className}`}>
      <span className={textClass}>{text}</span>
      {children}
    </label>
  );
}
