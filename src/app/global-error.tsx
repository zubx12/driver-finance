'use client';

/**
 * Global error boundary — catches unhandled errors that escape all route segments.
 * This is the last line of defense. Must be a client component.
 * Uses its own inline styles since global CSS may not be loaded during a crash.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          backgroundColor: '#0F294A',
          color: '#FFFFFF',
        }}
      >
        <div style={{ textAlign: 'center', padding: '2rem', maxWidth: '420px' }}>
          <div style={{
            width: '56px', height: '56px', margin: '0 auto 1rem', borderRadius: '9999px',
            backgroundColor: 'rgba(202, 138, 4, 0.18)', border: '1px solid #CA8A04',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#FACC15', fontSize: '1.5rem', fontWeight: 700,
          }}>!</div>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 600, marginBottom: '0.5rem' }}>
            Something went wrong
          </h1>
          <p style={{ fontSize: '0.875rem', color: '#9CA3AF', marginBottom: '1.5rem' }}>
            An unexpected error occurred. Your offline data is safe — nothing has been lost.
          </p>
          {error.digest && (
            <p style={{ fontSize: '0.75rem', color: '#6B7280', marginBottom: '1rem' }}>
              Error ID: {error.digest}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              padding: '0.75rem 1.5rem',
              fontSize: '0.875rem',
              fontWeight: 600,
              color: '#0F294A',
              backgroundColor: '#CA8A04',
              border: 'none',
              borderRadius: '0.5rem',
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
