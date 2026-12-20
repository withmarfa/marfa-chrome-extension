/**
 * Runs `work`, calling an extension API every 20 seconds until it settles, for at most five minutes. Chrome stops
 * the worker 30 seconds after its last event or extension API call, even while a fetch is still waiting, once no
 * page awaits its reply: after the popup closes, or for a menu item. It also stops a worker whose one request has
 * taken five minutes, so calling longer keeps nothing alive.
 */
export async function keptAlive<T>(
  work: () => Promise<T>,
  ping: () => Promise<unknown>,
  every = 20_000,
  most = 300_000,
): Promise<T> {
  const timer = setInterval(() => {
    ping().catch(() => undefined);
  }, every);
  const ceiling = setTimeout(() => {
    clearInterval(timer);
  }, most);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    clearTimeout(ceiling);
  }
}
