/**
 * Inside the Android app there is no HTTP server: every fetch("/api/...") call the
 * HUD already makes is answered by the Kotlin bridge instead, so the UI code stays
 * exactly as it is.
 */
type NativeBridge = {
  request: (path: string, method: string, body: string | null) => string;
};

export function installNativeBridge(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as unknown as { JarvisNative?: NativeBridge }).JarvisNative;
  if (!bridge) return false;

  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.includes("/api/")) return original(input as RequestInfo, init);

    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    const body = typeof init?.body === "string" ? init.body : null;
    try {
      const answer = bridge.request(path, method, body);
      return new Response(answer, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: String(error) }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  };
  return true;
}
