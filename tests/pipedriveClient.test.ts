import assert from "node:assert";
import { describe, it, beforeEach, afterEach } from "node:test";
import { PipedriveClient } from "../src/services/pipedriveClient";
import { PipedriveApiError, ValidationError } from "../src/utils/errors";

describe("PipedriveClient Tests", () => {
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe("Constructor & Initialization", () => {
    it("should throw ValidationError if apiKey is missing or blank", () => {
      assert.throws(
        () => new PipedriveClient({ apiKey: "" }),
        (err: any) => err instanceof ValidationError
      );
    });

    it("should construct valid base URL with companyDomain", async () => {
      let requestedUrl = "";
      global.fetch = (async (url: string | URL) => {
        requestedUrl = url.toString();
        return new Response(JSON.stringify({ success: true, data: { id: 1, name: "Test" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as any;

      const client = new PipedriveClient({
        apiKey: "test-token-123",
        companyDomain: "mycompany",
      });

      await client.getPersonById(1);
      assert.ok(requestedUrl.startsWith("https://mycompany.pipedrive.com/api/v1/persons/1"));
      assert.ok(requestedUrl.includes("api_token=test-token-123"));
    });
  });

  describe("searchPersonByName", () => {
    it("should return null if no items found", async () => {
      global.fetch = (async () => {
        return new Response(
          JSON.stringify({ success: true, data: { items: [] } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as any;

      const client = new PipedriveClient({ apiKey: "test-token" });
      const result = await client.searchPersonByName("NonExistent");
      assert.strictEqual(result, null);
    });

    it("should return full person object when exact match found", async () => {
      global.fetch = (async (url: string | URL) => {
        const urlStr = url.toString();
        if (urlStr.includes("/persons/search")) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                items: [
                  {
                    item: {
                      id: 42,
                      type: "person",
                      name: "Jason",
                    },
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (urlStr.includes("/persons/42")) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                id: 42,
                name: "Jason",
                email: [{ value: "Jason@email.com", primary: true, label: "work" }],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        throw new Error(`Unexpected url: ${urlStr}`);
      }) as any;

      const client = new PipedriveClient({ apiKey: "test-token" });
      const result = await client.searchPersonByName("Jason");

      assert.ok(result);
      assert.strictEqual(result.id, 42);
      assert.strictEqual(result.name, "Jason");
    });

    it("should disambiguate multiple matches by email", async () => {
      global.fetch = (async (url: string | URL) => {
        const urlStr = url.toString();
        if (urlStr.includes("/persons/search")) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                items: [
                  {
                    item: {
                      id: 10,
                      name: "Jason",
                      emails: ["other@email.com"],
                    },
                  },
                  {
                    item: {
                      id: 20,
                      name: "Jason",
                      emails: ["jason@email.com"],
                    },
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (urlStr.includes("/persons/20")) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { id: 20, name: "Jason", primary_email: "jason@email.com" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        throw new Error(`Unexpected url: ${urlStr}`);
      }) as any;

      const client = new PipedriveClient({ apiKey: "test-token" });
      const result = await client.searchPersonByName("Jason", {
        email: "jason@email.com",
      });

      assert.ok(result);
      assert.strictEqual(result.id, 20);
    });
  });

  describe("createPerson and updatePerson", () => {
    it("should send POST request with payload to create person", async () => {
      let sentBody: any;
      let sentMethod = "";

      global.fetch = (async (_url: string | URL, init: RequestInit) => {
        sentMethod = init.method || "GET";
        sentBody = JSON.parse(init.body as string);
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 100, ...sentBody },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }) as any;

      const client = new PipedriveClient({ apiKey: "test-token" });
      const created = await client.createPerson({
        name: "New Person",
        email: [{ value: "new@example.com", primary: true, label: "work" }],
      });

      assert.strictEqual(sentMethod, "POST");
      assert.strictEqual(sentBody.name, "New Person");
      assert.strictEqual(created.id, 100);
    });

    it("should send PUT request with payload to update person", async () => {
      let sentBody: any;
      let sentMethod = "";

      global.fetch = (async (_url: string | URL, init: RequestInit) => {
        sentMethod = init.method || "GET";
        sentBody = JSON.parse(init.body as string);
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 55, ...sentBody },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as any;

      const client = new PipedriveClient({ apiKey: "test-token" });
      const updated = await client.updatePerson(55, {
        name: "Updated Name",
      });

      assert.strictEqual(sentMethod, "PUT");
      assert.strictEqual(sentBody.name, "Updated Name");
      assert.strictEqual(updated.id, 55);
    });
  });

  describe("Error Handling & Retries", () => {
    it("should retry on HTTP 429 and succeed on subsequent attempt", async () => {
      let callCount = 0;

      global.fetch = (async () => {
        callCount++;
        if (callCount === 1) {
          return new Response(
            JSON.stringify({ success: false, error: "Rate limit exceeded" }),
            {
              status: 429,
              headers: {
                "Content-Type": "application/json",
                "Retry-After": "0.1",
              },
            }
          );
        }
        return new Response(
          JSON.stringify({ success: true, data: { id: 1, name: "Recovered" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as any;

      const client = new PipedriveClient({
        apiKey: "test-token",
        retryDelayMs: 50,
        maxRetries: 2,
      });

      const person = await client.getPersonById(1);
      assert.strictEqual(callCount, 2);
      assert.strictEqual(person.id, 1);
    });

    it("should throw PipedriveApiError for HTTP 401 Unauthorized", async () => {
      global.fetch = (async () => {
        return new Response(
          JSON.stringify({ success: false, error: "Invalid API token" }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        );
      }) as any;

      const client = new PipedriveClient({ apiKey: "invalid-token" });
      await assert.rejects(
        () => client.getPersonById(1),
        (err: any) => err instanceof PipedriveApiError && err.statusCode === 401
      );
    });
  });
});
