import {cookieStateAction, demoAction, DemoError,hasDbConfig} from '../../../lib/demo-engine.mjs';
import {parseDemoCommand,readSmallJson,reply,reportError,visitorCookie} from '../../../lib/demo-http.mjs';

export const runtime='nodejs';

export async function POST(request) {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new DemoError(403,'Cross-site access is not allowed.');
    const command = parseDemoCommand(await readSmallJson(request));
    const visitor = visitorCookie(request);
    const headers = new Headers();
    if (visitor.cookie) headers.append('Set-Cookie', visitor.cookie);
    if (process.env.DEMO_SESSION_SECRET && !hasDbConfig()) {
      const items = cookieStateAction(visitor.readState(), command);
      if (command.action !== 'list') headers.append('Set-Cookie',visitor.writeState(items));
      return reply({items,storage:'demo'},200,headers);
    }
    return reply(await demoAction(visitor.id, command),200,headers);
  } catch (error) {
    return reportError(error);
  }
}
