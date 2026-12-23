import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "edge-runtime", include: ["convex/attachments.test.ts", "src/lib/attachment-url.test.ts", "src/lib/file-tree.test.ts", "src/lib/public-files-terminal.test.ts", "src/lib/public-drive.test.ts", "src/lib/public-file-lookup.test.ts", "src/lib/file-sort.test.ts", "convex/events.test.ts", "src/lib/calendar.test.ts", "src/lib/meet.test.ts", "src/lib/search.test.ts", "convex/meetings.test.ts"] },
});
