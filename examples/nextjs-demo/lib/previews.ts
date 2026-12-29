export interface Preview {
  id: string;
  owner: string;
  prompt: string;
  status: "complete";
  output: string;
}

const shared = globalThis as { previews?: Map<string, Preview> };
export const previews = (shared.previews ??= new Map<string, Preview>());
