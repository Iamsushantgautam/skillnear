import React from 'react';
import Button from './Button';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="error-boundary">
          <h1>Something went wrong</h1>
          <p>
            This screen encountered an unexpected error. Reload to retry loading the latest data.
          </p>
          <pre className="error-boundary__trace">{this.state.error?.toString()}</pre>
          <Button variant="danger" onClick={() => window.location.reload()}>
            Reload page
          </Button>
        </section>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
