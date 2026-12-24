import React from "react";
import { AlertTriangle, Check, Copy, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string;
  copied: boolean;
}

function detectThai(): boolean {
  try {
    const raw = localStorage.getItem("soundsyncsub2vdo.settings");
    if (raw) {
      const parsed = JSON.parse(raw) as { uiLanguage?: string };
      if (parsed.uiLanguage === "th") return true;
      if (parsed.uiLanguage === "en") return false;
    }
  } catch {
    // Ignore storage access errors in crash state
  }
  return (globalThis.navigator?.language ?? "en").toLowerCase().startsWith("th");
}

function copyTextFallback(text: string): boolean {
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    componentStack: "",
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("[ErrorBoundary] Uncaught render error:", error, info.componentStack);
    this.setState({
      error,
      componentStack: info.componentStack ?? "",
    });
  }

  private buildErrorDetails(): string {
    const { error, componentStack } = this.state;
    const lines = [
      `SoundSyncSub2Vdo Crash Report`,
      `Time: ${new Date().toISOString()}`,
      `Message: ${error?.message ?? "Unknown error"}`,
    ];
    if (error?.stack) {
      lines.push("", "Stack:", error.stack);
    }
    if (componentStack.trim()) {
      lines.push("", "Component Stack:", componentStack.trim());
    }
    return lines.join("\n");
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleCopy = async () => {
    const text = this.buildErrorDetails();
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        ok = copyTextFallback(text);
      }
    } catch {
      ok = copyTextFallback(text);
    }
    if (ok) {
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2500);
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isTh = detectThai();
    const details = this.buildErrorDetails();

    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "var(--bg)",
          color: "var(--text)",
          fontFamily: "var(--ui-font)",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "560px",
            background: "var(--bg-panel)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-xl)",
            boxShadow: "var(--shadow)",
            padding: "24px",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <AlertTriangle size={24} style={{ color: "var(--err)", flexShrink: 0 }} />
            <div>
              <h1 style={{ margin: 0, fontSize: "var(--fs-xl)", fontWeight: 700 }}>
                {isTh ? "เกิดข้อผิดพลาดในการแสดงผล" : "Something went wrong"}
              </h1>
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: "var(--fs-sm)",
                  color: "var(--muted)",
                  lineHeight: 1.5,
                }}
              >
                {isTh
                  ? "หน้าจอเกิดปัญหาชั่วคราว คุณสามารถกดรีโหลดแอปเพื่อทำงานต่อ หรือคัดลอกรายละเอียดข้อผิดพลาดส่งให้ผู้พัฒนาตรวจสอบได้ครับ"
                  : "An unexpected error occurred. Reload the app to continue, or copy the error details to share for troubleshooting."}
              </p>
            </div>
          </div>

          <pre
            style={{
              margin: 0,
              padding: "12px",
              maxHeight: "220px",
              overflow: "auto",
              background: "var(--bg-raised)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              fontFamily: "var(--mono)",
              fontSize: "var(--fs-xs)",
              lineHeight: 1.45,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              color: "var(--text)",
            }}
          >
            {details}
          </pre>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => void this.handleCopy()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                height: "var(--ctrl-h-md)",
                padding: "0 14px",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--border)",
                background: "var(--bg-raised)",
                color: "var(--text)",
                cursor: "pointer",
                fontSize: "var(--fs-sm)",
                fontFamily: "inherit",
              }}
            >
              {this.state.copied ? <Check size={14} /> : <Copy size={14} />}
              {this.state.copied
                ? isTh
                  ? "คัดลอกแล้ว"
                  : "Copied"
                : isTh
                  ? "คัดลอกรายละเอียดข้อผิดพลาด"
                  : "Copy error details"}
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                height: "var(--ctrl-h-md)",
                padding: "0 16px",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--accent)",
                background: "var(--accent)",
                color: "var(--on-accent)",
                fontWeight: 600,
                cursor: "pointer",
                fontSize: "var(--fs-sm)",
                fontFamily: "inherit",
              }}
            >
              <RefreshCw size={14} />
              {isTh ? "รีโหลดแอป" : "Reload app"}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
