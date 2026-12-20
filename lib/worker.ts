import type { Answers, Request } from './messages';
import type { Session } from './session';

export type WorkerSession = Pick<
  Session,
  'status' | 'begin' | 'finish' | 'loadUsername' | 'disconnect'
>;

/** What the service worker answers each request from the extension's pages. */
export function answerer(session: WorkerSession) {
  return async (request: Request): Promise<Answers[Request['kind']]> => {
    switch (request.kind) {
      case 'status':
        return session.status();
      case 'begin':
        return session.begin(request.begin);
      case 'finish':
        return session.finish(request.answer);
      case 'refresh-profile':
        await session.loadUsername();
        return session.status();
      case 'disconnect':
        return { confirmed: await session.disconnect() };
      case 'change-address':
        return { confirmed: await session.disconnect({ forgetAddress: true }) };
    }
  };
}
