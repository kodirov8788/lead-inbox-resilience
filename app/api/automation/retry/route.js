import {retryQueued,DemoError} from '../../../../lib/demo-engine.mjs';
import {compareSecret,readSmallJson,reply,reportError} from '../../../../lib/demo-http.mjs';

export const runtime='nodejs';

export async function POST(request) {
  try {
    const token = process.env.DEMO_N8N_TOKEN;
    if (!token || token.length < 32) throw new DemoError(503,'Workflow integration is not configured.');
    if (!compareSecret(request.headers.get('authorization'),'Bearer '+token)) {
      throw new DemoError(401,'Invalid workflow authorization.');
    }
    const {limit=5} = await readSmallJson(request);
    if (!Number.isInteger(limit) || limit<1 || limit>25) throw new DemoError(400,'limit must be an integer from 1 to 25.');
    return reply(await retryQueued(limit));
  } catch (error) {
    return reportError(error);
  }
}
