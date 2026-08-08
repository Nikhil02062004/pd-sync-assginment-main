import assert from "node:assert";
import { describe, it, beforeEach, afterEach } from "node:test";
import { syncPdPerson } from "../src/index";
import type { FieldMapping, InputData } from "../src/types/mapping";
import { ValidationError } from "../src/utils/errors";

describe("syncPdPerson End-to-End Tests", () => {
  let originalFetch: typeof global.fetch;
  const originalEnv = process.env;

  beforeEach(() => {
    originalFetch = global.fetch;
    process.env = { ...originalEnv, PIPEDRIVE_API_KEY: "mock-api-key" };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  it("should create a new person when person is not found in Pipedrive", async () => {
    let createdPayload: any = null;

    global.fetch = (async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();

      // Search endpoint: Return no items
      if (urlStr.includes("/persons/search")) {
        return new Response(
          JSON.stringify({ success: true, data: { items: [] } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Create endpoint: POST /persons
      if (urlStr.includes("/persons") && init?.method === "POST") {
        createdPayload = JSON.parse(init.body as string);
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 999,
              name: createdPayload.name,
              email: createdPayload.email,
              phone: createdPayload.phone,
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }

      throw new Error(`Unexpected call to: ${urlStr}`);
    }) as any;

    const result = await syncPdPerson();

    assert.ok(result);
    assert.strictEqual(result.id, 999);
    assert.strictEqual(result.name, "Jason");
    assert.strictEqual(createdPayload.name, "Jason");
    assert.deepStrictEqual(createdPayload.email, [
      { value: "Jason@email.com", label: "work", primary: true },
    ]);
    assert.deepStrictEqual(createdPayload.phone, [
      { value: "123-456-7890", label: "home", primary: true },
    ]);
  });

  it("should update existing person when person is found in Pipedrive", async () => {
    let updatedPayload: any = null;

    global.fetch = (async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();

      // Search endpoint: Return existing person
      if (urlStr.includes("/persons/search")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  item: {
                    id: 300,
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

      // Get full person: GET /persons/300
      if (urlStr.includes("/persons/300") && (!init || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 300, name: "Jason" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Update endpoint: PUT /persons/300
      if (urlStr.includes("/persons/300") && init?.method === "PUT") {
        updatedPayload = JSON.parse(init.body as string);
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 300,
              name: updatedPayload.name,
              email: updatedPayload.email,
              phone: updatedPayload.phone,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      throw new Error(`Unexpected call to: ${urlStr}`);
    }) as any;

    const result = await syncPdPerson();

    assert.ok(result);
    assert.strictEqual(result.id, 300);
    assert.strictEqual(result.name, "Jason");
    assert.strictEqual(updatedPayload.name, "Jason");
  });

  it("should work with custom mappings and different input data structures", async () => {
    let sentPayload: any = null;

    global.fetch = (async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.includes("/persons/search")) {
        return new Response(
          JSON.stringify({ success: true, data: { items: [] } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (urlStr.includes("/persons") && init?.method === "POST") {
        sentPayload = JSON.parse(init.body as string);
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 501, ...sentPayload },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected call to: ${urlStr}`);
    }) as any;

    const customInput: InputData = {
      user: {
        firstName: "Sarah",
        lastName: "Connor",
      },
      contacts: {
        primaryEmail: "sarah@resistance.org",
        mobilePhone: "+1-555-0199",
      },
      location: {
        street: "456 Cyber Way",
        city: "Los Angeles",
        state: "CA",
        zip: "90001",
        country: "USA",
      },
      role: "Commander",
    };

    const customMappings: FieldMapping[] = [
      { pipedriveKey: "name", inputKey: "user.firstName" },
      { pipedriveKey: "email", inputKey: "contacts.primaryEmail" },
      { pipedriveKey: "phone", inputKey: "contacts.mobilePhone" },
      { pipedriveKey: "postal_address", inputKey: "location" },
      { pipedriveKey: "job_title", inputKey: "role" },
    ];

    const result = await syncPdPerson(customInput, customMappings);

    assert.strictEqual(result.id, 501);
    assert.strictEqual(sentPayload.name, "Sarah");
    assert.strictEqual(sentPayload.job_title, "Commander");
    assert.strictEqual(
      sentPayload.postal_address,
      "456 Cyber Way, Los Angeles, CA 90001, USA"
    );
    assert.deepStrictEqual(sentPayload.email, [
      { value: "sarah@resistance.org", label: "primaryEmail", primary: true },
    ]);
  });

  it("should throw ValidationError when PIPEDRIVE_API_KEY is missing", async () => {
    delete process.env.PIPEDRIVE_API_KEY;

    // Note: index.ts reads apiKey at module load, but client initialization validates apiKey.
    // If we test with missing apiKey:
    const { PipedriveClient } = await import("../src/services/pipedriveClient");
    assert.throws(
      () => new PipedriveClient({ apiKey: "" }),
      (err: any) => err instanceof ValidationError
    );
  });
});
