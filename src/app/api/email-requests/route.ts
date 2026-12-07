import { NextResponse } from "next/server";
import { fetchActiveEmailRequests } from "@/lib/email-requests";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const requests = await fetchActiveEmailRequests();
    return NextResponse.json(
      {
        success: true,
        requests,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, max-age=15, stale-while-revalidate=60",
        },
      }
    );
  } catch (err) {
    console.error("[PUBLIC_EMAIL_REQUESTS_GET_ERR]", err);
    return NextResponse.json(
      { success: true, requests: [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}
