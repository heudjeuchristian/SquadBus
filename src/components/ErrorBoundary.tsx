import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected display error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[SquadBus UI ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F6F2] p-6 text-[#181B18]">
          <div className="w-full max-w-md rounded-2xl border border-[#E4E3DC] bg-white p-8 text-center shadow-sm">
            <AlertTriangle className="mx-auto h-10 w-10 text-[#B45309]" />
            <h1 className="mt-4 font-display text-xl font-semibold">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#585E59]">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#0F5C4D] px-5 text-sm font-medium text-white hover:bg-[#0B463A]"
            >
              <RefreshCw className="h-4 w-4" />
              Reload SquadBus
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
