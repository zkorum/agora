import { strToU8, zipSync } from "fflate";

import planner from "$server/landing/agora-facilitation.md?raw";

export const prerender = true;

export function GET() {
  const archive = zipSync(
    { "agora-facilitation/SKILL.md": strToU8(planner) },
    { mtime: new Date(1980, 0, 1) },
  );
  return new Response(new Uint8Array(archive), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="agora-facilitation.zip"',
    },
  });
}
