import { NextResponse } from "next/server";
import { getMeta, NO_STORE } from "../../../lib/serverQuestions";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(getMeta(), { headers: NO_STORE });
}
