import React from 'react';
import { AlertTriangle, ChevronDown, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  stack?: string;
  showDetails: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '', showDetails: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
      stack: error.stack,
    };
  }

  componentDidCatch(error: Error) {
    console.error('ROADGUARD ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F3F6FA] dark:bg-[#080D18] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-[#141F30] border border-slate-200 dark:border-[#1E2D44] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#e11d48] dark:text-[#FF5268]">
              <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-semibold">Interface Recovery Required</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
              {this.state.message}
            </p>
            {this.state.stack && (
              <div className="border-t border-slate-200 dark:border-[#1E2D44] pt-3">
                <button
                  type="button"
                  onClick={() => this.setState((s) => ({ showDetails: !s.showDetails }))}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${this.state.showDetails ? 'rotate-180' : ''}`} />
                  {this.state.showDetails ? 'Hide technical details' : 'Show technical details'}
                </button>
                {this.state.showDetails && (
                  <pre className="mt-2 p-3 rounded-lg bg-slate-100 dark:bg-[#080D18] border border-slate-200 dark:border-[#1E2D44] text-[10px] font-mono overflow-x-auto max-h-40 text-slate-600 dark:text-slate-400">
                    {this.state.stack}
                  </pre>
                )}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '', showDetails: false });
                  window.location.reload();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#39A9FF] text-[#080D18] hover:bg-[#5cb8ff] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reload Application
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
