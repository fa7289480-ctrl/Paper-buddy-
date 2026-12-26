import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl border border-[#080925]/12 bg-white p-6 text-center shadow-sm dark:border-white/12 dark:bg-[#10132C]">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-[#080925]/8 text-[#080925] dark:bg-white/10 dark:text-white">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#080925] dark:text-white">
              Something went wrong in this view
            </h2>
            <p className="mt-1.5 text-sm text-[#282828]/75 dark:text-white/70">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-4 inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#080925] px-4 py-2 text-sm font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
            >
              <RotateCcw className="h-4 w-4" />
              Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
