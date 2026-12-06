import React from "react";
import { AlertTriangle, Check, Copy, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scope?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
      errorStack: "",
      copied: false,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    const err = error instanceof Error ? error : new Error(String(error));
    return {
      hasError: true,
      errorMessage: err.message || "Unexpected rendering error.",
      errorStack: err.stack || "",
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error("[ZeroNoise ErrorBoundary]", error, info.componentStack);
  }

  handleCopy = () => {
    const payload = `ZeroNoise UI Error (${this.props.scope ?? "root"})\nMessage: ${
      this.state.errorMessage
    }\n\n${this.state.errorStack}`;
    navigator.clipboard?.writeText(payload).catch(() => {});
    this.setState({ copied: true });
    window.setTimeout(() => this.setState({ copied: false }), 2000);
  };

  handleReset = () => {
    this.setState({
      hasError: false,
      errorMessage: "",
      errorStack: "",
      copied: false,
    });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[320px] h-full w-full flex items-center justify-center bg-[#09090B] text-zinc-100 p-6">
        <div className="max-w-md w-full rounded-2xl border border-rose-500/25 bg-zinc-950/95 p-6 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-rose-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-100">
                Something went wrong in {this.props.scope ?? "ZeroNoise"}
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Your system tweaks and active gaming processes were not affected.
                You can recover the view safely below.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-black/50 border border-white/[0.06] p-3 font-mono text-[11px] text-rose-300/90 break-words max-h-28 overflow-auto">
            {this.state.errorMessage}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try Recovering View
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
            >
              Reload UI
            </button>
            <button
              type="button"
              onClick={this.handleCopy}
              title="Copy error details"
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
            >
              {this.state.copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
