/** What an API key may be allowed to do. Shared with the page where keys are made. */
export const apiScopes = [
  'demos:read',
  'demos:write',
  'demos:publish',
  'demos:delete',
  'results:read',
  'leads:read',
] as const;
export type ApiScope = (typeof apiScopes)[number];
