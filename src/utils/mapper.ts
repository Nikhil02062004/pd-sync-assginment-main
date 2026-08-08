import type { FieldMapping, InputData, PipedrivePersonPayload } from "../types/mapping";
import type { PipedriveContactInfo } from "../types/pipedrive";
import { MappingError } from "./errors";

// Common key aliases to handle typos or variation across data sources
const ALIAS_MAP: Record<string, string[]> = {
  phone: ["phoneNumber", "phones", "phone_number", "contact_number", "mobile"],
  phoneNumber: ["phone", "phones", "phone_number", "contact_number", "mobile"],
  email: ["emailAdress", "emailAddress", "emails", "mail"],
  emailAdress: ["email", "emailAddress", "emails", "mail"],
  emailAddress: ["email", "emailAdress", "emails", "mail"],
  name: ["fullName", "full_name", "clientName", "personName"],
  fullName: ["name", "full_name", "clientName", "personName"],
  address: ["postalAddress", "postal_address", "location"],
};

/**
 * Safely extracts a value from a nested object via dot path (e.g. 'address.city').
 * Falls back to known key aliases if not found directly.
 */
export function getNestedValue(obj: Record<string, any> | undefined | null, path: string): any {
  if (!obj || typeof obj !== "object" || !path) {
    return undefined;
  }

  // 1. Direct path lookup
  const parts = path.trim().split(".");
  let current: any = obj;
  let found = true;

  for (const part of parts) {
    if (current && typeof current === "object" && part in current) {
      current = current[part];
    } else {
      found = false;
      break;
    }
  }

  if (found && current !== undefined && current !== null) {
    return current;
  }

  // 2. Alias fallback (e.g. path is "phone.home", but object has "phoneNumber": { "home": "..." })
  const firstKey = parts[0];
  const aliases = ALIAS_MAP[firstKey] || [];

  for (const alias of aliases) {
    if (alias in obj) {
      const aliasParts = [alias, ...parts.slice(1)];
      let aliasCurrent: any = obj;
      let aliasFound = true;

      for (const part of aliasParts) {
        if (aliasCurrent && typeof aliasCurrent === "object" && part in aliasCurrent) {
          aliasCurrent = aliasCurrent[part];
        } else {
          aliasFound = false;
          break;
        }
      }

      if (aliasFound && aliasCurrent !== undefined && aliasCurrent !== null) {
        return aliasCurrent;
      }
    }
  }

  return undefined;
}

/**
 * Normalizes phone or email inputs into Pipedrive's array format:
 * [{ value: string, label?: string, primary?: boolean }]
 */
export function formatContactField(
  value: any,
  defaultLabel = "work"
): PipedriveContactInfo[] | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  // Single string / number
  if (typeof value === "string" || typeof value === "number") {
    const stringVal = String(value).trim();
    if (!stringVal) return undefined;
    return [
      {
        value: stringVal,
        label: defaultLabel,
        primary: true,
      },
    ];
  }

  // Array of strings or contact objects
  if (Array.isArray(value)) {
    const list: PipedriveContactInfo[] = [];
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (typeof item === "string" || typeof item === "number") {
        const str = String(item).trim();
        if (str) {
          list.push({
            value: str,
            label: defaultLabel,
            primary: i === 0,
          });
        }
      } else if (item && typeof item === "object" && item.value) {
        list.push({
          value: String(item.value).trim(),
          label: item.label || defaultLabel,
          primary: item.primary ?? i === 0,
        });
      }
    }
    return list.length > 0 ? list : undefined;
  }

  // Object with labeled keys (e.g. { home: "123", work: "456" })
  if (typeof value === "object") {
    const list: PipedriveContactInfo[] = [];
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const val = value[key];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        list.push({
          value: String(val).trim(),
          label: key,
          primary: i === 0,
        });
      }
    }
    return list.length > 0 ? list : undefined;
  }

  return undefined;
}

/**
 * Formats address object or string into a single line postal_address string.
 */
export function formatAddressField(value: any): string | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || undefined;
  }

  if (typeof value === "object") {
    const parts = [
      value.street,
      value.city,
      value.state ? `${value.state} ${value.zip || ""}`.trim() : value.zip,
      value.country,
    ].filter((p) => p && typeof p === "string" && p.trim() !== "");

    return parts.length > 0 ? parts.join(", ") : undefined;
  }

  return undefined;
}

/**
 * Finds person name from mapping rules or standard fallback fields.
 */
export function findMappedName(
  inputData: InputData,
  mappings: FieldMapping[]
): string | undefined {
  if (!inputData || typeof inputData !== "object") {
    return undefined;
  }

  // 1. Explicit name mapping
  const nameMapping = mappings.find(
    (m) => m.pipedriveKey?.trim().toLowerCase() === "name"
  );

  if (nameMapping?.inputKey) {
    const val = getNestedValue(inputData, nameMapping.inputKey);
    if (val && typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }

  // 2. Separate first_name and last_name mappings
  const firstNameMapping = mappings.find(
    (m) => m.pipedriveKey?.trim().toLowerCase() === "first_name"
  );
  const lastNameMapping = mappings.find(
    (m) => m.pipedriveKey?.trim().toLowerCase() === "last_name"
  );

  const firstName = firstNameMapping ? getNestedValue(inputData, firstNameMapping.inputKey) : undefined;
  const lastName = lastNameMapping ? getNestedValue(inputData, lastNameMapping.inputKey) : undefined;

  if (firstName || lastName) {
    const combined = `${firstName || ""} ${lastName || ""}`.trim();
    if (combined) return combined;
  }

  // 3. Fallback to common name keys in inputData
  for (const fallbackKey of ["fullName", "name", "full_name", "clientName"]) {
    const val = getNestedValue(inputData, fallbackKey);
    if (val && typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }

  return undefined;
}

/**
 * Transforms raw input data to Pipedrive person payload using mapping list.
 */
export function buildPipedrivePersonPayload(
  inputData: InputData,
  mappings: FieldMapping[]
): PipedrivePersonPayload {
  if (!Array.isArray(mappings)) {
    throw new MappingError("Mappings must be an array of FieldMapping objects");
  }

  if (!inputData || typeof inputData !== "object") {
    throw new MappingError("Input data must be a non-null object");
  }

  const payload: PipedrivePersonPayload = {};

  for (const mapping of mappings) {
    if (!mapping.pipedriveKey || !mapping.inputKey) {
      continue;
    }

    const pipedriveKey = mapping.pipedriveKey.trim();
    const rawValue = getNestedValue(inputData, mapping.inputKey);

    if (rawValue === undefined || rawValue === null || rawValue === "") {
      continue;
    }

    // Infer contact label if input key is nested (e.g. phone.home -> "home")
    const keyParts = mapping.inputKey.split(".");
    const suggestedLabel = keyParts.length > 1 ? keyParts[keyParts.length - 1] : "work";

    switch (pipedriveKey.toLowerCase()) {
      case "name":
        if (typeof rawValue === "string") {
          payload.name = rawValue.trim();
        }
        break;

      case "email": {
        const formattedEmail = formatContactField(rawValue, suggestedLabel);
        if (formattedEmail && formattedEmail.length > 0) {
          payload.email = formattedEmail;
        }
        break;
      }

      case "phone": {
        const formattedPhone = formatContactField(rawValue, suggestedLabel);
        if (formattedPhone && formattedPhone.length > 0) {
          payload.phone = formattedPhone;
        }
        break;
      }

      case "postal_address":
      case "address": {
        const formattedAddress = formatAddressField(rawValue);
        if (formattedAddress) {
          payload.postal_address = formattedAddress;
        }
        break;
      }

      default:
        payload[pipedriveKey] = rawValue;
        break;
    }
  }

  return payload;
}
