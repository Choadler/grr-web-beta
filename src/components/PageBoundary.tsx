import { Component, Suspense, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

type BoundaryProps = { children: ReactNode; pathname: string; retry: string }

class RouteError extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }

  // Reset a failed route on navigation. Healthy sibling tools share the
  // mounted league dashboard and its already loaded administration state.
  componentDidUpdate(previous: BoundaryProps, previousState: { failed: boolean }) {
    if (previousState.failed && previous.pathname !== this.props.pathname) {
      this.setState({ failed: false })
    }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <section className="container state-message" role="alert">
      <h1>This page could not load</h1>
      <p>Check your connection and try again.</p>
      <a className="button" href={this.props.retry}>Try again</a>
    </section>
  }
}

export function PageBoundary({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  return <RouteError pathname={pathname} retry={pathname.startsWith('/admin') ? '/admin' : pathname + search}>
    <Suspense fallback={<p className="state-message" role="status">Loading page…</p>}>{children}</Suspense>
  </RouteError>
}
