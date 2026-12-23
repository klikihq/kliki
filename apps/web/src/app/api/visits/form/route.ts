import { FormInput } from '@kliki/schema';
import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { clientAddress, errorResponse, isSameOrigin, jsonError, readJson } from '@/lib/request';
import { submitForm } from '@/lib/visits';

/** Answers to a form in a published demo. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('cross_site', 403);
  try {
    if (!(await rateLimit(`form:${clientAddress(request)}`, 20, 600)))
      return jsonError('rate_limited', 429);
    const outcome = await submitForm(FormInput.parse(await readJson(request, 32 * 1024)));
    if (outcome.status === 'ok') return new Response(null, { status: 204 });
    if (outcome.status === 'problems')
      return NextResponse.json({ problems: outcome.problems }, { status: 422 });
    return jsonError(outcome.status, outcome.status === 'gone' ? 410 : 429);
  } catch (error) {
    return errorResponse(error);
  }
}
