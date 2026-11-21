// Minimal stub: refuses everything until the routes are built (task 7).
const REFUSAL_BODY = '{"error":"not-found"}';

export default {
  async fetch(): Promise<Response> {
    return new Response(REFUSAL_BODY, {
      status: 404,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  },
  async scheduled(): Promise<void> {
    // The January 1 unlock job arrives in task 5.15.
  },
};
