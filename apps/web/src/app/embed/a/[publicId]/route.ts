import { answerAssistant, showAssistant } from '@/lib/assistant-page';

type Context = RouteContext<'/embed/a/[publicId]'>;

export async function GET(_request: Request, context: Context) {
  return showAssistant((await context.params).publicId, 'embed');
}

export async function POST(request: Request, context: Context) {
  return answerAssistant(request, (await context.params).publicId, 'embed');
}
