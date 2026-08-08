import assert from "node:assert";
import { describe, it } from "node:test";
import {
  buildPipedrivePersonPayload,
  findMappedName,
  formatAddressField,
  formatContactField,
  getNestedValue,
} from "../src/utils/mapper";
import type { FieldMapping, InputData } from "../src/types/mapping";

describe("Mapper Utility Tests", () => {
  describe("getNestedValue", () => {
    it("should retrieve shallow property values", () => {
      const data = { fullName: "Jason Bourne" };
      assert.strictEqual(getNestedValue(data, "fullName"), "Jason Bourne");
    });

    it("should retrieve deeply nested property values with dot-notation", () => {
      const data = {
        address: {
          city: "Metropolis",
          geo: { lat: 40.7128, lng: -74.006 },
        },
      };
      assert.strictEqual(getNestedValue(data, "address.city"), "Metropolis");
      assert.strictEqual(getNestedValue(data, "address.geo.lat"), 40.7128);
    });

    it("should resolve intelligent aliases (phone.home -> phoneNumber.home)", () => {
      const data = {
        phoneNumber: {
          home: "123-456-7890",
          work: "987-654-3210",
        },
      };
      assert.strictEqual(getNestedValue(data, "phone.home"), "123-456-7890");
      assert.strictEqual(getNestedValue(data, "phone.work"), "987-654-3210");
    });

    it("should resolve alias for misspelled email field (email -> emailAdress)", () => {
      const data = { emailAdress: "test@example.com" };
      assert.strictEqual(getNestedValue(data, "email"), "test@example.com");
      assert.strictEqual(getNestedValue(data, "emailAddress"), "test@example.com");
    });

    it("should return undefined for non-existent paths gracefully", () => {
      const data = { name: "Test" };
      assert.strictEqual(getNestedValue(data, "non.existent.path"), undefined);
      assert.strictEqual(getNestedValue(null, "name"), undefined);
      assert.strictEqual(getNestedValue(undefined, "name"), undefined);
    });
  });

  describe("formatContactField", () => {
    it("should format single string value into contact info array", () => {
      const result = formatContactField("test@example.com", "work");
      assert.deepStrictEqual(result, [
        { value: "test@example.com", label: "work", primary: true },
      ]);
    });

    it("should format array of strings into contact info array", () => {
      const result = formatContactField(["111-222", "333-444"], "mobile");
      assert.deepStrictEqual(result, [
        { value: "111-222", label: "mobile", primary: true },
        { value: "333-444", label: "mobile", primary: false },
      ]);
    });

    it("should format labeled object into contact info array", () => {
      const result = formatContactField({
        home: "123-456",
        work: "789-012",
      });
      assert.deepStrictEqual(result, [
        { value: "123-456", label: "home", primary: true },
        { value: "789-012", label: "work", primary: false },
      ]);
    });

    it("should return undefined for empty or invalid inputs", () => {
      assert.strictEqual(formatContactField(undefined), undefined);
      assert.strictEqual(formatContactField(null), undefined);
      assert.strictEqual(formatContactField("   "), undefined);
      assert.strictEqual(formatContactField([]), undefined);
    });
  });

  describe("formatAddressField", () => {
    it("should return trimmed string as-is", () => {
      assert.strictEqual(
        formatAddressField("  123 Main St, Anytown  "),
        "123 Main St, Anytown"
      );
    });

    it("should format structured address object into readable string", () => {
      const addr = {
        street: "123 Main St",
        city: "Anytown",
        state: "CA",
        zip: "12345",
        country: "USA",
      };
      assert.strictEqual(
        formatAddressField(addr),
        "123 Main St, Anytown, CA 12345, USA"
      );
    });
  });

  describe("findMappedName", () => {
    it("should find name from explicit name mapping", () => {
      const data = { fullName: "Alice Smith" };
      const mappings: FieldMapping[] = [
        { pipedriveKey: "name", inputKey: "fullName" },
      ];
      assert.strictEqual(findMappedName(data, mappings), "Alice Smith");
    });

    it("should synthesize name from first_name and last_name mappings", () => {
      const data = { fName: "Bob", lName: "Jones" };
      const mappings: FieldMapping[] = [
        { pipedriveKey: "first_name", inputKey: "fName" },
        { pipedriveKey: "last_name", inputKey: "lName" },
      ];
      assert.strictEqual(findMappedName(data, mappings), "Bob Jones");
    });

    it("should fall back to standard name fields in input data", () => {
      const data = { fullName: "Charlie Brown" };
      const mappings: FieldMapping[] = [
        { pipedriveKey: "email", inputKey: "email" },
      ];
      assert.strictEqual(findMappedName(data, mappings), "Charlie Brown");
    });
  });

  describe("buildPipedrivePersonPayload", () => {
    it("should correctly map input data using mappings.json structure", () => {
      const inputData: InputData = {
        fullName: "Jason",
        emailAdress: "Jason@email.com",
        phoneNumber: {
          home: "123-456-7890",
          work: "098-765-4321",
        },
      };

      const mappings: FieldMapping[] = [
        { pipedriveKey: "name", inputKey: "fullName" },
        { pipedriveKey: "email", inputKey: "emailAdress" },
        { pipedriveKey: "phone", inputKey: "phone.home" },
      ];

      const payload = buildPipedrivePersonPayload(inputData, mappings);

      assert.strictEqual(payload.name, "Jason");
      assert.deepStrictEqual(payload.email, [
        { value: "Jason@email.com", label: "work", primary: true },
      ]);
      assert.deepStrictEqual(payload.phone, [
        { value: "123-456-7890", label: "home", primary: true },
      ]);
    });

    it("should handle custom fields and ignore unmapped or missing fields", () => {
      const inputData: InputData = {
        clientName: "Diana Prince",
        notes: "VIP Client",
        customVipLevel: 5,
      };

      const mappings: FieldMapping[] = [
        { pipedriveKey: "name", inputKey: "clientName" },
        { pipedriveKey: "notes", inputKey: "notes" },
        { pipedriveKey: "a1b2c3d4e5_vip_level", inputKey: "customVipLevel" },
        { pipedriveKey: "phone", inputKey: "missingPhone" },
      ];

      const payload = buildPipedrivePersonPayload(inputData, mappings);

      assert.strictEqual(payload.name, "Diana Prince");
      assert.strictEqual(payload.notes, "VIP Client");
      assert.strictEqual(payload.a1b2c3d4e5_vip_level, 5);
      assert.strictEqual(payload.phone, undefined);
    });
  });
});
