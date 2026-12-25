import { answerAssistant, showAssistant } from '@/lib/assistant-page';

type Context = RouteContext<'/a/[publicId]'>;

export async function GET(_request: Request, context: Context) {
  return showAssistant((await context.params).publicId, 'page');
}

export async function POST(request: Request, context: Context) {
  return answerAssistant(request, (await context.params).publicId, 'page');
}
