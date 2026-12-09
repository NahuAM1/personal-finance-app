import type { LookupAddress } from "node:dns";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import type { IncomingMessage, RequestListener } from "node:http";
import { createServer as createTcpServer } from "node:net";
import type { AddressInfo, Server } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_RESPONSE_BYTES,
  checkBaseUrl,
  createPinnedFetch,
  isPublicAddress,
} from "./base-url-guard";
import type { CheckedBaseUrl, HttpsRequest, ResolveHost } from "./base-url-guard";

const PUBLIC_V4: LookupAddress = { address: "203.0.114.7", family: 4 };
const PUBLIC_V6: LookupAddress = { address: "2606:4700::7", family: 6 };
const LOOPBACK: LookupAddress = { address: "127.0.0.1", family: 4 };

function resolvesTo(...addresses: LookupAddress[]): ReturnType<typeof vi.fn<ResolveHost>> {
  return vi.fn<ResolveHost>(async () => addresses);
}

/** Every address is reached by its number: no test asks a real DNS server. */
const neverAsked = vi.fn<ResolveHost>(async () => {
  throw new Error("DNS must not be asked");
});

const openServers: Server[] = [];

async function listen(server: Server): Promise<number> {
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === "string") throw new Error("No port");
  return address.port;
}

function serve(listener: RequestListener): Promise<number> {
  return listen(createHttpServer(listener));
}

afterEach(async () => {
  neverAsked.mockClear();
  await Promise.all(
    openServers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

describe("isPublicAddress", () => {
  it.each([
    // This network
    "0.0.0.0", "0.255.255.255",
    // Private
    "10.0.0.0", "10.255.255.255", "172.16.0.0", "172.31.255.255", "192.168.0.0", "192.168.255.255",
    // CGNAT, with the metadata address of Alibaba Cloud
    "100.64.0.0", "100.100.100.200", "100.127.255.255",
    // Loopback
    "127.0.0.0", "127.0.0.1", "127.255.255.255",
    // Link-local, with the metadata addresses of most clouds
    "169.254.0.0", "169.254.169.254", "169.254.170.2", "169.254.255.255",
    // Protocol assignments, with the metadata address of Oracle Cloud
    "192.0.0.0", "192.0.0.192", "192.0.0.255",
    // Documentation, benchmarks and the old 6to4 relays
    "192.0.2.0", "192.0.2.255", "198.51.100.0", "198.51.100.255", "203.0.113.0", "203.0.113.255",
    "198.18.0.0", "198.19.255.255", "192.88.99.0", "192.88.99.255",
    // Multicast, reserved and broadcast
    "224.0.0.0", "239.255.255.255", "240.0.0.0", "255.255.255.255",
    // The metadata address of Azure, in a public range
    "168.63.129.16",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    "1.0.0.0", "8.8.8.8", "9.255.255.255", "11.0.0.0", "100.63.255.255", "100.128.0.0",
    "126.255.255.255", "128.0.0.0", "168.63.129.15", "168.63.129.17", "169.253.255.255",
    "169.255.0.0", "172.15.255.255", "172.32.0.0", "191.255.255.255", "192.0.1.0", "192.0.3.0",
    "192.88.98.255", "192.88.100.0", "192.167.255.255", "192.169.0.0", "198.17.255.255",
    "198.20.0.0", "198.51.99.255", "198.51.101.0", "203.0.112.255", "203.0.114.0",
    "223.255.255.255",
  ])("accepts %s, next to a refused range", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    // Unspecified and loopback
    "::", "::1", "0:0:0:0:0:0:0:1",
    // IPv4 mapped, compatible and translated, whatever the IPv4 address is
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:8.8.8.8", "::127.0.0.1", "::8.8.8.8",
    "::ffff:0:127.0.0.1", "64:ff9b::10.0.0.1", "64:ff9b::8.8.8.8", "64:ff9b:1::1",
    // IPv4 in Teredo and in 6to4
    "2001::1", "2001:0:7f00:1::", "2002:7f00:1::", "2002:a00:1::1", "2002:808:808::1", "2002:ffff::",
    // Protocol assignments, benchmarks, ORCHID and documentation
    "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff", "2001:2::1", "2001:10::1", "2001:20::1",
    "2001:db8::1", "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff", "3fff::1", "3fff:fff:ffff::1",
    // Discard, segment routing and what nobody assigned
    "100::1", "5f00::1", "1fff:ffff::1", "4000::1", "e000::1",
    // Unique local, with the metadata addresses of AWS and Google Cloud
    "fc00::", "fd00:ec2::254", "fd20:ce::254", "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    // Link-local, with and without a zone, and the old site-local
    "fe80::", "fe80::1", "fe80::1%eth0", "febf:ffff::1", "fec0::1", "feff::1",
    // Multicast
    "ff00::", "ff02::1", "ff0e::1", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    // A zone makes any address local to a link
    "2606:4700::7%eth0",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([
    "2000::1", "2001:200::1", "2001:4860:4860::8888", "2001:db7:ffff::1", "2001:db9::1",
    "2001:ffff::1", "2003::1", "2606:4700:4700::1111", "2a00:1450:4001::1", "2C0F:FB50::1",
    "3ffe:ffff::1", "3fff:1000::1",
  ])("accepts %s", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    "", " 8.8.8.8", "8.8.8.8 ", "8.8.8.8:443", "8.8.8", "08.8.8.8", "0x8.8.8.8", "134744072",
    "[2606:4700::7]", "2606:4700::7::", "example.com",
  ])("refuses %j, which is not an address", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});

describe("checkBaseUrl", () => {
  it.each([
    ["https://api.example.com/v1", "https://api.example.com/v1", "api.example.com"],
    ["https://api.example.com", "https://api.example.com", "api.example.com"],
    ["https://api.example.com/", "https://api.example.com", "api.example.com"],
    ["https://api.example.com:443/openai/v1//", "https://api.example.com/openai/v1", "api.example.com"],
    [" HTTPS://API.Example.COM./v1/ ", "https://api.example.com/v1", "api.example.com"],
    ["https://ａｐｉ。example.com/v1", "https://api.example.com/v1", "api.example.com"],
    ["https://ñandú.example/v1", "https://xn--and-6ma2c.example/v1", "xn--and-6ma2c.example"],
    ["https://localhost.example.com", "https://localhost.example.com", "localhost.example.com"],
    ["https://notlocalhost", "https://notlocalhost", "notlocalhost"],
  ])("accepts %j and asks DNS once", async (value, baseUrl, hostname) => {
    const resolveHost = resolvesTo(PUBLIC_V4, PUBLIC_V6);

    expect(await checkBaseUrl(value, resolveHost)).toEqual({
      ok: true,
      value: { baseUrl, addresses: [PUBLIC_V4, PUBLIC_V6] },
    });
    expect(resolveHost.mock.calls).toEqual([[hostname]]);
  });

  it.each([
    ["https://203.0.114.7/v1", "https://203.0.114.7/v1", PUBLIC_V4],
    ["https://3405804039/v1", "https://203.0.114.7/v1", PUBLIC_V4],
    ["https://[2606:4700::7]/v1", "https://[2606:4700::7]/v1", PUBLIC_V6],
    ["https://[2606:4700:0:0::0007]", "https://[2606:4700::7]", PUBLIC_V6],
  ])("accepts the public address %s without asking DNS", async (value, baseUrl, address) => {
    expect(await checkBaseUrl(value, neverAsked)).toEqual({
      ok: true,
      value: { baseUrl, addresses: [address] },
    });
    expect(neverAsked).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed", ""],
    ["malformed", "api.example.com/v1"],
    ["malformed", "https://"],
    ["malformed", "https:// /v1"],
    ["malformed", "https://exa mple.com"],
    ["malformed", "https://256.0.0.1"],
    ["malformed", "https://1.2.3.4.5"],
    ["malformed", "https://[::1"],
    // A zone would choose the network interface.
    ["malformed", "https://[fe80::1%25eth0]/v1"],
    ["malformed", "https://[fe80::1%eth0]/v1"],
    // The path of each request is added at the end.
    ["malformed", "https://api.example.com/v1?key=value"],
    ["malformed", "https://api.example.com/v1#fragment"],
    ["not_https", "http://api.example.com/v1"],
    ["not_https", "http://127.0.0.1:11434/v1"],
    ["not_https", "ftp://api.example.com"],
    ["not_https", "wss://api.example.com"],
    ["not_https", "file:///etc/hosts"],
    ["not_https", "javascript:alert(1)"],
    ["not_https", "data:text/plain,hello"],
    ["not_https", "api.example.com:443/v1"],
    ["has_credentials", "https://user@api.example.com"],
    ["has_credentials", "https://user:x@api.example.com"],
    ["has_credentials", "https://:x@api.example.com"],
    ["has_credentials", "https://api.example.com@127.0.0.1/v1"],
    ["port_not_allowed", "https://api.example.com:8443"],
    ["port_not_allowed", "https://api.example.com:80"],
    ["port_not_allowed", "https://api.example.com:0"],
    ["port_not_allowed", "https://127.0.0.1:6379"],
  ])("answers %s to %j without asking DNS", async (code, value) => {
    expect(await checkBaseUrl(value, neverAsked)).toEqual({ ok: false, error: { code } });
    expect(neverAsked).not.toHaveBeenCalled();
  });

  it.each([
    ["long", "a".repeat(2048)],
    ["long once normalized", "ñ".repeat(400)],
    // A pattern that goes back over them would take minutes.
    ["long because of the slashes", `${"/".repeat(1_000_000)}a`],
  ])("refuses a base URL that does not fit in its column: %s", async (_, path) => {
    const start = performance.now();

    expect(await checkBaseUrl(`https://api.example.com/${path}`, neverAsked)).toEqual({
      ok: false,
      error: { code: "malformed" },
    });
    expect(performance.now() - start).toBeLessThan(200);
  });

  it.each([
    // Names of this machine
    "https://localhost", "https://localhost/v1", "https://LOCALHOST", "https://localhost.",
    "https://localhost..", "https://api.localhost", "https://API.LocalHost.", "https://ⓛⓞⓒⓐⓛⓗⓞⓢⓣ",
    "https://%6c%6f%63%61%6c%68%6f%73%74", "https://loc­alhost", "https://ｌｏｃａｌｈｏｓｔ",
    // IPv4 in decimal, octal, hexadecimal and short forms
    "https://127.0.0.1", "https://127.0.0.1.", "https://127.1", "https://127.0.1",
    "https://2130706433", "https://2130706433.", "https://0x7f000001", "https://0X7F000001",
    "https://0x7f.0.0.1", "https://0x7f.1", "https://0177.0.0.1", "https://017700000001",
    "https://00000177.1", "https://0", "https://0x0", "https://0.0.0.0", "https://127.0.0.0x1",
    "https://10.1", "https://192.168.257", "https://3232235777", "https://0xa9fea9fe",
    "https://169.254.43518", "https://0251.0376.0251.0376",
    // Unicode digits and dots
    "https://①②⑦.⓪.⓪.①", "https://127。0。0。1", "https://１２７．０．０．１", "https://𝟏𝟐𝟕.𝟎.𝟎.𝟏",
    "https://%31%32%37.0.0.1",
    // A backslash ends the host
    "https://127.0.0.1\\@api.example.com",
    // IPv6, also with an IPv4 address inside
    "https://[::1]", "https://[::]", "https://[0:0:0:0:0:0:0:1]", "https://[::ffff:127.0.0.1]",
    "https://[::ffff:7f00:1]", "https://[0:0:0:0:0:FFFF:7F00:0001]", "https://[::127.0.0.1]",
    "https://[::ffff:0:127.0.0.1]", "https://[64:ff9b::169.254.169.254]", "https://[64:ff9b:1::1]",
    "https://[2002:7f00:1::]", "https://[2001:0:7f00:1::]", "https://[fe80::1]", "https://[fc00::1]",
    "https://[fd00:ec2::254]", "https://[ff02::1]",
    // Metadata and the rest of the ranges
    "https://169.254.169.254/latest/meta-data", "https://168.63.129.16", "https://100.100.100.200",
    "https://192.0.0.192", "https://224.0.0.1", "https://255.255.255.255",
  ])("refuses %j without asking DNS", async (value) => {
    expect(await checkBaseUrl(value, neverAsked)).toEqual({
      ok: false,
      error: { code: "private_address" },
    });
    expect(neverAsked).not.toHaveBeenCalled();
  });

  it.each<[string, LookupAddress[]]>([
    ["private", [{ address: "10.0.0.5", family: 4 }]],
    ["loopback", [LOOPBACK]],
    ["loopback in IPv6", [{ address: "::1", family: 6 }]],
    ["link-local", [{ address: "169.254.169.254", family: 4 }]],
    ["link-local with a zone", [{ address: "fe80::1%eth0", family: 6 }]],
    ["unique local", [{ address: "fd12:3456::1", family: 6 }]],
    ["CGNAT", [{ address: "100.64.0.1", family: 4 }]],
    ["multicast", [{ address: "224.0.0.251", family: 4 }]],
    ["IPv4 mapped", [{ address: "::ffff:10.0.0.5", family: 6 }]],
    ["IPv4 translated", [{ address: "64:ff9b::a00:5", family: 6 }]],
    ["only the first bad", [LOOPBACK, PUBLIC_V4]],
    ["only the last bad", [PUBLIC_V4, PUBLIC_V6, LOOPBACK]],
    ["only one family bad", [PUBLIC_V4, { address: "::1", family: 6 }]],
    ["not an address", [{ address: "api.example.com", family: 4 }]],
  ])("refuses a host whose addresses are %s", async (_, addresses) => {
    expect(await checkBaseUrl("https://api.example.com/v1", resolvesTo(...addresses))).toEqual({
      ok: false,
      error: { code: "private_address" },
    });
  });

  it("answers that the host does not resolve", async () => {
    const unresolved = { ok: false, error: { code: "unresolved" } };
    const failing = vi.fn<ResolveHost>(async () => {
      throw new Error("getaddrinfo ENOTFOUND api.example.com");
    });

    expect(await checkBaseUrl("https://api.example.com", failing)).toEqual(unresolved);
    expect(await checkBaseUrl("https://api.example.com", resolvesTo())).toEqual(unresolved);
  });
});

describe("createPinnedFetch", () => {
  /** What the guard would answer, for a server that listens on this machine. */
  function pinnedHere(port: number): CheckedBaseUrl {
    return { baseUrl: `https://llm.invalid:${port}/v1`, addresses: [LOOPBACK] };
  }

  /** The same connection without TLS, which would need a certificate. */
  const withoutTls: HttpsRequest = (url, options, onResponse) =>
    httpRequest(new URL(url.href.replace("https:", "http:")), options, onResponse);

  async function textOf(request: IncomingMessage): Promise<string> {
    let text = "";
    for await (const chunk of request) text += String(chunk);
    return text;
  }

  it("connects to the checked address, whatever the name resolves to", async () => {
    const received = vi.fn();
    const port = await serve(async (request, response) => {
      const { method, url, headers } = request;
      received({ method, url, headers, body: await textOf(request) });
      response.writeHead(201, { "content-type": "application/json", "x-request-id": "7" });
      response.end('{"ok":true}');
    });
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    const response = await send(`https://llm.invalid:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { authorization: "Bearer key", "content-type": "application/json" },
      body: '{"model":"m"}',
    });

    expect(response.status).toBe(201);
    expect(response.headers.get("x-request-id")).toBe("7");
    expect(await response.json()).toEqual({ ok: true });
    expect(received).toHaveBeenCalledTimes(1);
    expect(received.mock.calls[0]?.[0]).toMatchObject({
      method: "POST",
      url: "/v1/chat/completions",
      body: '{"model":"m"}',
      headers: {
        host: `llm.invalid:${port}`,
        authorization: "Bearer key",
        "content-type": "application/json",
        "content-length": "13",
        "accept-encoding": "identity",
      },
    });
  });

  it("uses the answer that was checked when DNS changes afterwards", async () => {
    const resolveHost = vi
      .fn<ResolveHost>()
      .mockResolvedValueOnce([PUBLIC_V4, PUBLIC_V6])
      .mockResolvedValue([LOOPBACK]);
    const request = vi.fn<HttpsRequest>(() => {
      throw new Error("stop here");
    });

    const checked = await checkBaseUrl("https://rebind.example/v1", resolveHost);
    if (!checked.ok) throw new Error("The host must pass");
    const send = createPinnedFetch(checked.value, request);
    await expect(send("https://rebind.example/v1/chat/completions")).rejects.toThrow("stop here");

    const lookup = request.mock.calls[0]?.[1].lookup;
    const answered = vi.fn();
    lookup?.("rebind.example", { all: true }, answered);
    lookup?.("rebind.example", {}, answered);

    expect(answered.mock.calls).toEqual([
      [null, [PUBLIC_V4, PUBLIC_V6]],
      [null, PUBLIC_V4.address, PUBLIC_V4.family],
    ]);
    expect(resolveHost).toHaveBeenCalledTimes(1);
  });

  it("checks the certificate and shares no connection", async () => {
    const request = vi.fn<HttpsRequest>(() => {
      throw new Error("stop here");
    });
    const send = createPinnedFetch(pinnedHere(443), request);
    await expect(send("https://llm.invalid/v1")).rejects.toThrow("stop here");

    expect(request.mock.calls[0]?.[0].href).toBe("https://llm.invalid/v1");
    expect(request.mock.calls[0]?.[1]).toMatchObject({ agent: false, rejectUnauthorized: true });
  });

  it("opens a connection for each request", async () => {
    const server = createHttpServer((_, response) => response.end());
    const connected = vi.fn();
    server.on("connection", connected);
    const port = await listen(server);
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    await send(`https://llm.invalid:${port}/v1`);
    await send(`https://llm.invalid:${port}/v1`);

    expect(connected).toHaveBeenCalledTimes(2);
  });

  it.each([301, 302, 303, 307, 308])("does not follow a %i to a private address", async (status) => {
    const privateHit = vi.fn();
    const privatePort = await serve((_, response) => {
      privateHit();
      response.end("secret");
    });
    const publicHit = vi.fn();
    const port = await serve((_, response) => {
      publicHit();
      response.writeHead(status, { location: `http://127.0.0.1:${privatePort}/` });
      response.end();
    });
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    const response = await send(`https://llm.invalid:${port}/v1`, {
      method: "POST",
      body: "{}",
      redirect: "follow",
    });

    expect(response.status).toBe(status);
    expect(publicHit).toHaveBeenCalledTimes(1);
    expect(privateHit).not.toHaveBeenCalled();
  });

  it.each([
    "https://other.example/v1",
    "https://127.0.0.1/v1",
    "http://llm.invalid/v1",
    "https://llm.invalid:8443/v1",
    "https://llm.invalid.other.example/v1",
    "https://llm.invalid@127.0.0.1/v1",
  ])("refuses to leave the checked origin for %s", async (url) => {
    const request = vi.fn<HttpsRequest>(() => {
      throw new Error("No connection expected");
    });
    const send = createPinnedFetch(pinnedHere(443), request);

    await expect(send(url)).rejects.toThrow(/origin|credentials/);
    expect(request).not.toHaveBeenCalled();
  });

  it("does not let the caller choose the host that the server sees", async () => {
    const hosts = vi.fn();
    const port = await serve((request, response) => {
      hosts(request.headers.host);
      response.end();
    });
    const send = createPinnedFetch(pinnedHere(port), withoutTls);
    await send(`https://llm.invalid:${port}/v1`, { headers: { host: "internal.example" } });

    expect(hosts.mock.calls).toEqual([[`llm.invalid:${port}`]]);
  });

  it("stops reading an answer that does not end", async () => {
    let written = 0;
    const closed = vi.fn();
    const port = await serve((_, response) => {
      response.on("close", closed);
      const chunk = Buffer.alloc(64 * 1024, "a");
      const writeMore = (): void => {
        for (let room = true; room && !response.destroyed; written += chunk.length) {
          room = response.write(chunk);
        }
      };
      response.on("drain", writeMore);
      writeMore();
    });
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    await expect(send(`https://llm.invalid:${port}/v1`)).rejects.toThrow(/too long/);
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    expect(written).toBeLessThan(MAX_RESPONSE_BYTES * 20);
  });

  it("reads an answer of the longest size", async () => {
    const port = await serve((_, response) => response.end(Buffer.alloc(MAX_RESPONSE_BYTES, "a")));
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    const response = await send(`https://llm.invalid:${port}/v1`);
    expect(await response.text()).toHaveLength(MAX_RESPONSE_BYTES);
  });

  it.each(["before the answer", "in the middle of the answer"])(
    "stops when the caller gives up %s",
    async (moment) => {
      const closed = vi.fn();
      const caller = new AbortController();
      const port = await serve((_, response) => {
        response.on("close", closed);
        if (moment !== "before the answer") response.write("half");
        setTimeout(() => caller.abort(), 20);
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls);

      await expect(
        send(`https://llm.invalid:${port}/v1`, { signal: caller.signal }),
      ).rejects.toThrow();
      await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    },
  );

  // An answer that the server invents must not bring the process down.
  it.each([
    ["a status that does not exist", "HTTP/1.1 999 Weird\r\nContent-Length: 2\r\n\r\nhi"],
    ["an upgrade", "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"],
    ["something that is not HTTP", "hello\r\n\r\n"],
    ["nothing", ""],
    ["half an answer", "HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\nhalf"],
  ])("rejects on %s", async (_, answer) => {
    const port = await listen(
      createTcpServer((socket) => {
        socket.on("error", () => socket.destroy());
        socket.once("data", () => socket.end(answer));
      }),
    );
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    await expect(send(`https://llm.invalid:${port}/v1`)).rejects.toThrow();
  });

  it.each([204, 205, 304])("gives back a %i, which has no body", async (status) => {
    const port = await serve((_, response) => response.writeHead(status).end());
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    expect((await send(`https://llm.invalid:${port}/v1`)).status).toBe(status);
  });

  it("rejects when nobody listens", async () => {
    const port = await serve((_, response) => response.end());
    await Promise.all(
      openServers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
    );
    const send = createPinnedFetch(pinnedHere(port), withoutTls);

    await expect(send(`https://llm.invalid:${port}/v1`)).rejects.toThrow();
  });
  describe("with an answer in events", () => {
    const EVENTS = { "content-type": "text/event-stream; charset=utf-8" };
    const LIMITS = { maxBytes: 256 * 1024, idleMs: 60_000 };

    async function textUntil(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
      const { value } = await reader.read();
      return new TextDecoder().decode(value);
    }

    function readerOf(response: Response): ReadableStreamDefaultReader<Uint8Array> {
      if (!response.body) throw new Error("The answer has a body");
      return response.body.getReader();
    }

    it("gives each piece as it arrives, from the checked address", async () => {
      let sendSecond = (): void => {};
      const closed = vi.fn();
      const port = await serve((_, response) => {
        response.on("close", closed);
        response.writeHead(200, EVENTS).write("data: one\n\n");
        sendSecond = (): void => void response.end("data: two\n\n");
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls, LIMITS);

      const response = await send(`https://llm.invalid:${port}/v1`, { method: "POST", body: "{}" });
      const reader = readerOf(response);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(EVENTS["content-type"]);
      expect(await textUntil(reader)).toBe("data: one\n\n");
      expect(closed).not.toHaveBeenCalled();

      sendSecond();
      expect(await textUntil(reader)).toBe("data: two\n\n");
      expect((await reader.read()).done).toBe(true);
    });

    it("keeps the certificate check, the address and the connection of its own", async () => {
      const request = vi.fn<HttpsRequest>(() => {
        throw new Error("stop here");
      });
      const send = createPinnedFetch(pinnedHere(443), request, LIMITS);
      await expect(
        send("https://llm.invalid/v1", { headers: { accept: "text/event-stream" } }),
      ).rejects.toThrow("stop here");

      const answered = vi.fn();
      request.mock.calls[0]?.[1].lookup?.("llm.invalid", { all: true }, answered);
      expect(answered.mock.calls).toEqual([[null, [LOOPBACK]]]);
      expect(request.mock.calls[0]?.[1]).toMatchObject({ agent: false, rejectUnauthorized: true });
    });

    it("stops reading one that does not end", async () => {
      const closed = vi.fn();
      const port = await serve((_, response) => {
        response.on("close", closed);
        response.writeHead(200, EVENTS);
        const chunk = Buffer.alloc(64 * 1024, "a");
        const writeMore = (): void => {
          while (!response.destroyed && response.write(chunk));
        };
        response.on("drain", writeMore);
        writeMore();
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls, LIMITS);

      const response = await send(`https://llm.invalid:${port}/v1`);
      await expect(response.text()).rejects.toThrow(/too long/);
      await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    });

    it("stops waiting for one that goes silent", async () => {
      const closed = vi.fn();
      const port = await serve((_, response) => {
        response.on("close", closed);
        response.writeHead(200, EVENTS).write("data: one\n\n");
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls, { ...LIMITS, idleMs: 50 });

      const response = await send(`https://llm.invalid:${port}/v1`);
      await expect(response.text()).rejects.toThrow(/silent/);
      await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    });

    it.each(["abort", "cancel"] as const)("closes the connection on %s", async (how) => {
      const closed = vi.fn();
      const caller = new AbortController();
      const port = await serve((_, response) => {
        response.on("close", closed);
        response.writeHead(200, EVENTS).write("data: one\n\n");
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls, LIMITS);

      const response = await send(`https://llm.invalid:${port}/v1`, { signal: caller.signal });
      const reader = readerOf(response);
      await textUntil(reader);
      expect(closed).not.toHaveBeenCalled();

      if (how === "abort") {
        caller.abort();
        await expect(reader.read()).rejects.toThrow();
      } else {
        await reader.cancel();
      }
      await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    });

    it("fails when the connection drops halfway", async () => {
      const port = await serve((_, response) => {
        response.writeHead(200, EVENTS).write("data: one\n\n");
        setTimeout(() => response.destroy(), 20);
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls, LIMITS);

      const reader = readerOf(await send(`https://llm.invalid:${port}/v1`));
      expect(await textUntil(reader)).toBe("data: one\n\n");
      await expect(reader.read()).rejects.toThrow();
    });

    it("does not follow a redirect", async () => {
      const privateHit = vi.fn();
      const privatePort = await serve((_, response) => {
        privateHit();
        response.end("secret");
      });
      const port = await serve((_, response) => {
        response.writeHead(307, { ...EVENTS, location: `http://127.0.0.1:${privatePort}/` }).end();
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls, LIMITS);

      const response = await send(`https://llm.invalid:${port}/v1`, { method: "POST", body: "{}" });
      expect(response.status).toBe(307);
      expect(privateHit).not.toHaveBeenCalled();
    });

    it("reads an error whole, with the limit of any other answer", async () => {
      const port = await serve((_, response) => {
        response.writeHead(500, EVENTS).end(Buffer.alloc(MAX_RESPONSE_BYTES + 1, "a"));
      });
      const send = createPinnedFetch(pinnedHere(port), withoutTls, {
        ...LIMITS,
        maxBytes: MAX_RESPONSE_BYTES * 2,
      });

      await expect(send(`https://llm.invalid:${port}/v1`)).rejects.toThrow(/too long/);
    });
  });
});
