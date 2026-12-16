import { Component, type ErrorInfo, type ReactNode } from "react";
import { ErrorFrame } from "./ErrorFrame";

/**
 * Catches a render error in a page so the rest of the app keeps working: the page shows the error instead of the
 * whole window going blank. Give it a `resetKey` (the route) so moving to another page clears the error.
 */
export class PageErrorBoundary extends Component<{ children: ReactNode; resetKey: string; title?: string }, { error: Error | null; key: string }> {
  state = { error: null as Error | null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { error: Error | null; key: string }) {
    return props.resetKey === state.key ? null : { error: null, key: props.resetKey };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[GetGo Tools][Page render failed]", { error, componentStack: info.componentStack });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <section className="page-error" role="alert">
      <ErrorFrame message={`${this.props.title ?? "This page hit an error and could not be shown."} ${error.message}`}
        copyValue={`${error.message}\n${error.stack ?? ""}`} />
    </section>;
  }
}
