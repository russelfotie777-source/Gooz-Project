import { merchantFeedResponse } from "@/lib/merchantFeedRoute";

// English Merchant Center feed: translated products only (lib/merchantFeed.ts).
export function GET() {
  return merchantFeedResponse("en");
}
