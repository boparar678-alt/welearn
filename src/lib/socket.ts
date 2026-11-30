export interface SocketAckError {
  error?: string;
  ok?: boolean;
}

export interface ClientSocket {
  id: string;
  connected: boolean;
  on: (event: string, fn: (...args: any[]) => void) => void;
  off: (event: string, fn?: (...args: any[]) => void) => void;
  emit: (event: string, ...args: any[]) => void;
  disconnect: () => void;
}

declare global {
  interface Window {
    io?: (opts?: Record<string, unknown>) => ClientSocket;
  }
}

export function createSocket(): ClientSocket {
  if (typeof window === 'undefined' || typeof window.io !== 'function') {
    throw new Error('Socket.IO client script failed to load.');
  }
  return window.io({
    transports: ['websocket', 'polling'],
  });
}
