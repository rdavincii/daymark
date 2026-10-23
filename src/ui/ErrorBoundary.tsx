import { Component, type ErrorInfo, type ReactNode } from 'react';

/** Last line of defence: a rendering bug shows a calm recovery screen instead of a blank page. Saved data is untouched. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Daymark rendering error', error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="min-h-dvh grid place-items-center p-6 bg-bg text-ink">
        <div className="max-w-sm text-center space-y-4">
          <h1 className="font-display text-xl font-semibold">Something went wrong</h1>
          <p className="text-sm text-muted">Your entries are safe: they are stored on this device and in your account. Reloading usually fixes this.</p>
          <p className="text-xs text-muted break-words">{this.state.error.message}</p>
          <button type="button" onClick={() => location.reload()} className="press bg-accent text-accent-ink rounded-md min-h-11 px-5 font-medium">Reload Daymark</button>
        </div>
      </div>
    );
  }
}
