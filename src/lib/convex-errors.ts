import { ConvexError } from "convex/values";
import { NextResponse } from "next/server";

/** A rule the user broke (such as the meeting limit) is worth saying; anything else is left to the route guard. */
export function explained<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof ConvexError && typeof error.data === "string") return NextResponse.json({ error: error.data }, { status: 400 });
      throw error;
    }
  };
}
