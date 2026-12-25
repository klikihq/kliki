export type ZanooStandIn = {
  state: {
    calls: { name: string; args: Record<string, unknown> }[];
    revoked: string[];
    renewals: number;
    scope: string | null;
    refuse: { name: string; text: string } | null;
    templates: { name: string; language: string; bodyPreview: string }[];
  };
  agree: (address: string, answer?: { error?: string }) => string;
  origin: string;
  end: (all?: boolean) => void;
  close: () => void;
};
export function startZanooStandIn(port?: number): Promise<ZanooStandIn>;
