/**
 * Runs once when the server starts. Bad settings stop the server here,
 * with a clear message, instead of failing on the first request.
 */
export async function register() {
  if (process.env['NEXT_RUNTIME'] === 'nodejs') {
    await import('./instrumentation-node');
  }
}
