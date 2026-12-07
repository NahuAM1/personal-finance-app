import "server-only";
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { RequestOptions } from "node:https";
import { BlockList, isIP } from "node:net";
import type { LookupFunction } from "node:net";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";

// A base URL that a user types makes this server call any address (SSRF). The
// check and the connection go together: `createPinnedFetch` reaches only the
// addresses that `checkBaseUrl` saw.

export type BaseUrlRejectionCode =
  | "malformed"
  | "not_https"
  | "has_credentials"
  | "port_not_allowed"
  | "private_address"
  | "unresolved";

export interface BaseUrlRejection {
  code: BaseUrlRejectionCode;
}

export interface CheckedBaseUrl {
  /** Normalized, without a slash at the end. */
  baseUrl: string;
  /** Every address of the host, all of them public. */
  addresses: readonly [LookupAddress, ...LookupAddress[]];
}

export type ResolveHost = (hostname: string) => Promise<LookupAddress[]>;

export type HttpsRequest = (
  url: URL,
  options: RequestOptions,
  onResponse: (response: IncomingMessage) => void,
) => ClientRequest;

/** What `user_ai_credentials.base_url` holds. */
const MAX_BASE_URL_LENGTH = 2048;

/** An answer that does not stream takes a few kilobytes. */
export const MAX_RESPONSE_BYTES = 1024 * 1024;

export interface StreamLimits {
  maxBytes: number;
  /** The longest silence between two pieces. */
  idleMs: number;
}

/** Each token of a chat travels in a piece of some 300 bytes. */
const STREAM_LIMITS: StreamLimits = { maxBytes: 8 * 1024 * 1024, idleMs: 60_000 };

type Subnet = readonly [network: string, prefix: number];

// Everything that IANA does not list as globally reachable, and Azure's metadata
// address. https://www.iana.org/assignments/iana-ipv4-special-registry
const REFUSED_IPV4: readonly Subnet[] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["168.63.129.16", 32],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];

// Only global unicast passes. That leaves out loopback, unique local, link-local,
// multicast and the forms that hold an IPv4 address: ::/96, ::ffff:0:0/96,
// ::ffff:0:0:0/96 and 64:ff9b::/16.
const ACCEPTED_IPV6: readonly Subnet[] = [["2000::", 3]];

// Protocol assignments with Teredo, documentation and 6to4.
// https://www.iana.org/assignments/iana-ipv6-special-registry
const REFUSED_IPV6: readonly Subnet[] = [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
];

function blockList(subnets: readonly Subnet[], family: "ipv4" | "ipv6"): BlockList {
  const list = new BlockList();
  for (const [network, prefix] of subnets) list.addSubnet(network, prefix, family);
  return list;
}

const refusedIpv4 = blockList(REFUSED_IPV4, "ipv4");
const acceptedIpv6 = blockList(ACCEPTED_IPV6, "ipv6");
const refusedIpv6 = blockList(REFUSED_IPV6, "ipv6");

/** False for anything that is not written as an address, or has a zone. */
export function isPublicAddress(address: string): boolean {
  switch (address.includes("%") ? 0 : isIP(address)) {
    case 4:
      return !refusedIpv4.check(address, "ipv4");
    case 6:
      return acceptedIpv6.check(address, "ipv6") && !refusedIpv6.check(address, "ipv6");
    default:
      return false;
  }
}

async function resolveWithDns(hostname: string): Promise<LookupAddress[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

async function addressesOf(hostname: string, resolveHost: ResolveHost): Promise<LookupAddress[]> {
  const family = isIP(hostname);
  if (family !== 0) return [{ address: hostname, family }];
  try {
    return await resolveHost(hostname);
  } catch {
    return [];
  }
}

/**
 * Accepts an https URL on the default port, without credentials, whose host has
 * only public addresses.
 */
export async function checkBaseUrl(
  value: string,
  resolveHost: ResolveHost = resolveWithDns,
): Promise<Result<CheckedBaseUrl, BaseUrlRejection>> {
  if (value.length > MAX_BASE_URL_LENGTH || !URL.canParse(value)) {
    return err({ code: "malformed" });
  }

  // The parser writes every spelling of an IPv4 address in the usual form, and
  // Unicode hosts in ASCII. Setting the host again covers what the dots hid.
  const url = new URL(value);
  url.hostname = url.hostname.replace(/\.+$/, "");

  if (url.protocol !== "https:") return err({ code: "not_https" });
  if (url.username || url.password) return err({ code: "has_credentials" });
  if (url.port) return err({ code: "port_not_allowed" });
  // The path of each request is added at the end of the base URL.
  if (url.search || url.hash) return err({ code: "malformed" });
  const baseUrl = `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  if (baseUrl.length > MAX_BASE_URL_LENGTH) return err({ code: "malformed" });
  if (/(^|\.)localhost$/.test(url.hostname)) return err({ code: "private_address" });

  const hostname = url.hostname.replace(/^\[(.+)\]$/, "$1");
  const [first, ...others] = await addressesOf(hostname, resolveHost);
  if (!first) return err({ code: "unresolved" });
  if (![first, ...others].every(({ address }) => isPublicAddress(address))) {
    return err({ code: "private_address" });
  }

  return ok({ baseUrl, addresses: [first, ...others] });
}

/** Answers with the checked addresses, whatever the name resolves to by now. */
function pinnedLookup(addresses: CheckedBaseUrl["addresses"]): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all) callback(null, [...addresses]);
    else callback(null, addresses[0].address, addresses[0].family);
  };
}

const STATUSES_WITHOUT_BODY: readonly number[] = [204, 205, 304];

async function readResponse(incoming: IncomingMessage): Promise<Response> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of incoming) {
    const bytes: Buffer = chunk;
    size += bytes.length;
    // Leaving the loop closes the connection.
    if (size > MAX_RESPONSE_BYTES) throw new Error("The answer is too long");
    chunks.push(bytes);
  }

  const status = incoming.statusCode ?? 0;
  const body = STATUSES_WITHOUT_BODY.includes(status) ? null : Buffer.concat(chunks);
  return new Response(body, { status, headers: headersOf(incoming) });
}

function headersOf(incoming: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (typeof value === "string") headers.set(name, value);
  }
  return headers;
}

/** Only a good answer in events streams. Errors and redirects are read whole. */
function isEventStream({ statusCode, headers }: IncomingMessage): boolean {
  return statusCode === 200 && /^text\/event-stream\b/i.test(headers["content-type"] ?? "");
}

async function nextPiece(
  pieces: AsyncIterator<Buffer>,
  idleMs: number,
): Promise<IteratorResult<Buffer>> {
  const { promise: silence, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error("The answer went silent")), idleMs);
  try {
    return await Promise.race([pieces.next(), silence]);
  } finally {
    clearTimeout(timer);
  }
}

/** Passes the answer on as it arrives. Nobody reading it closes the connection. */
function streamResponse(incoming: IncomingMessage, { maxBytes, idleMs }: StreamLimits): Response {
  const pieces: AsyncIterator<Buffer> = incoming[Symbol.asyncIterator]();
  // Closing the connection fails the reading, which may not be waiting any more.
  incoming.on("error", () => {});
  let size = 0;

  const body = new ReadableStream<Uint8Array>({
    async pull(controller): Promise<void> {
      try {
        const piece = await nextPiece(pieces, idleMs);
        if (piece.done) return controller.close();

        size += piece.value.length;
        if (size > maxBytes) throw new Error("The answer is too long");
        controller.enqueue(new Uint8Array(piece.value));
      } catch (error) {
        controller.error(error);
        incoming.destroy();
      }
    },
    cancel(): void {
      incoming.destroy();
    },
  });
  return new Response(body, { status: 200, headers: headersOf(incoming) });
}

/**
 * `fetch` for one checked base URL. It connects to the checked addresses, with a
 * connection of its own, and gives back redirects instead of following them. It
 * reads the whole answer before returning, unless it is a stream of events.
 */
export function createPinnedFetch(
  target: CheckedBaseUrl,
  request: HttpsRequest = httpsRequest,
  limits: StreamLimits = STREAM_LIMITS,
): typeof fetch {
  const { origin } = new URL(target.baseUrl);

  return async (input, init) => {
    const outgoing = new Request(input, init);
    // The signal of a `Request` stops following the caller's once nothing holds the
    // request, and a stream outlives it.
    const signal = init?.signal ?? outgoing.signal;
    const url = new URL(outgoing.url);
    if (url.origin !== origin) throw new TypeError("The request leaves the checked origin");

    const headers = new Headers(outgoing.headers);
    headers.delete("host");
    headers.set("accept-encoding", "identity");
    const body = Buffer.from(await outgoing.arrayBuffer());

    const incoming = await new Promise<IncomingMessage>((resolve, reject) => {
      const call = request(
        url,
        {
          method: outgoing.method,
          headers: Object.fromEntries(headers),
          signal,
          lookup: pinnedLookup(target.addresses),
          // A shared agent could reuse a connection to another address.
          agent: false,
          // Whatever NODE_TLS_REJECT_UNAUTHORIZED says.
          rejectUnauthorized: true,
        },
        resolve,
      );
      call.on("error", reject);
      // An upgrade closes the connection without an error.
      call.on("close", () => reject(new Error("The connection closed without an answer")));
      call.end(body);
    });
    return isEventStream(incoming) ? streamResponse(incoming, limits) : readResponse(incoming);
  };
}
