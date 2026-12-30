import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('InkNote error boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#F4F4F1] p-6 text-zinc-900 dark:bg-[#111214] dark:text-zinc-100">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h1 className="font-display text-xl font-semibold">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              Your handwritten notes are safely stored offline. Reload the app to continue writing.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-blue-800 px-5 text-sm font-medium text-white transition hover:bg-blue-700"
            >
              Reload InkNote
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
