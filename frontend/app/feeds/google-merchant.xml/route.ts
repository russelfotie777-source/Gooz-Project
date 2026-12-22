import { merchantFeedResponse } from "@/lib/merchantFeedRoute";

// Google Merchant Center product feed, French — the URL to register in
// Merchant Center (Products > Feeds, scheduled fetch). See lib/merchantFeed.ts.
export function GET() {
  return merchantFeedResponse("fr");
}
