/**
 * Runs `work`, calling an extension API every 20 seconds until it settles. Chrome stops the worker 30 seconds after
 * its last event or extension API call, even while a fetch is still waiting, once no page awaits its reply: after
 * the popup closes, or for a menu item.
 */
export async function keptAlive<T>(
  work: () => Promise<T>,
  ping: () => Promise<unknown>,
  every = 20_000,
): Promise<T> {
  const timer = setInterval(() => {
    ping().catch(() => undefined);
  }, every);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
