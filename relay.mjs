import { request, Agent } from "node:https";
import { gunzipSync } from "node:zlib";

// Keep relay credentials server-side. TLS uses a service-specific trust anchor.
let agent;
export function relay(body) {
  const { host, ca, cert, key } = JSON.parse(process.env.TRANSPORT_RELAY);
  agent ??= new Agent({
    keepAlive: true,
    maxSockets: 12,
    maxFreeSockets: 4,
    ca,
    cert,
    key,
  });
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: host,
        port: 8443,
        servername: "server.transport.internal",
        path: "/rpc",
        method: "POST",
        agent,
        signal: AbortSignal.timeout(14000),
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks = [];
        res.on("error", reject);
        res.on("data", (part) => chunks.push(part));
        res.on("end", () => {
          try {
            if (res.statusCode !== 200)
              throw new Error("Transport relay HTTP " + res.statusCode);
            const bytes = Buffer.concat(chunks);
            resolve(
              JSON.parse(
                res.headers["content-encoding"] === "gzip"
                  ? gunzipSync(bytes)
                  : bytes,
              ),
            );
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
