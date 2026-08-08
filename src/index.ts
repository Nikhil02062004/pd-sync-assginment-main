import dotenv from "dotenv";
import type { FieldMapping, InputData } from "./types/mapping";
import type { PipedrivePerson } from "./types/pipedrive";
import defaultInputData from "./mappings/inputData.json";
import defaultMappings from "./mappings/mappings.json";
import { PipedriveClient } from "./services/pipedriveClient";
import { AppError, ValidationError } from "./utils/errors";
import { buildPipedrivePersonPayload, findMappedName } from "./utils/mapper";

// Load environment variables from .env file
dotenv.config();

/**
 * Synchronizes person data from a local JSON source to Pipedrive using configurable field mappings.
 *
 * Flow:
 * 1. Validates environment configuration and input parameters.
 * 2. Resolves field mappings and builds the Pipedrive Person payload.
 * 3. Identifies the person's name from mapped fields.
 * 4. Checks whether a Pipedrive Person with that name already exists:
 *    - If FOUND: Updates the existing Person with mapped attributes.
 *    - If NOT FOUND: Creates a new Person with mapped attributes.
 * 5. Returns the resulting PipedrivePerson object.
 *
 * @param customInputData Optional custom input data object (defaults to src/mappings/inputData.json)
 * @param customMappings Optional custom mappings array (defaults to src/mappings/mappings.json)
 * @returns Promise resolving to the synchronized PipedrivePerson
 */
export const syncPdPerson = async (
  customInputData?: InputData,
  customMappings?: FieldMapping[]
): Promise<PipedrivePerson> => {
  try {
    const rawInput = customInputData ?? (defaultInputData as InputData);
    const mappingsList = customMappings ?? (defaultMappings as FieldMapping[]);

    const apiKey = process.env.PIPEDRIVE_API_KEY;
    const companyDomain = process.env.PIPEDRIVE_COMPANY_DOMAIN;

    console.log("[syncPdPerson] Starting Pipedrive Person synchronization...");

    // Validate API credentials
    if (!apiKey || !apiKey.trim()) {
      throw new ValidationError(
        "PIPEDRIVE_API_KEY is not defined. Please add PIPEDRIVE_API_KEY to your .env file."
      );
    }

    // 1. Build Pipedrive Person Payload according to mapping rules
    const payload = buildPipedrivePersonPayload(rawInput, mappingsList);

    // 2. Resolve the person's name (required for search & identification)
    const personName = payload.name || findMappedName(rawInput, mappingsList);
    if (!personName) {
      throw new ValidationError(
        "Unable to determine person name from input data. Ensure a field is mapped to 'name' or provides a valid name.",
        "name"
      );
    }

    // Ensure payload has the resolved name
    payload.name = personName;

    // 3. Initialize Pipedrive API Client
    const client = new PipedriveClient({
      apiKey,
      companyDomain,
    });

    // Secondary disambiguation criteria if available (e.g. email / phone)
    const secondaryEmail = Array.isArray(payload.email)
      ? payload.email[0]?.value
      : typeof payload.email === "string"
      ? payload.email
      : undefined;

    const secondaryPhone = Array.isArray(payload.phone)
      ? payload.phone[0]?.value
      : typeof payload.phone === "string"
      ? payload.phone
      : undefined;

    console.log(`[syncPdPerson] Searching for existing Pipedrive Person with name: "${personName}"...`);
    const existingPerson = await client.searchPersonByName(personName, {
      email: secondaryEmail,
      phone: secondaryPhone,
    });

    let resultPerson: PipedrivePerson;

    if (existingPerson) {
      // Branch: Existing Person found -> Update
      console.log(
        `[syncPdPerson] Found existing Person (ID: ${existingPerson.id}, Name: "${existingPerson.name}"). Updating person...`
      );
      resultPerson = await client.updatePerson(existingPerson.id, payload);
      console.log(
        `[syncPdPerson] Successfully updated Pipedrive Person (ID: ${resultPerson.id}).`
      );
    } else {
      // Branch: Person not found -> Create new
      console.log(
        `[syncPdPerson] No existing Person found with name "${personName}". Creating new Person...`
      );
      resultPerson = await client.createPerson(payload);
      console.log(
        `[syncPdPerson] Successfully created new Pipedrive Person (ID: ${resultPerson.id}).`
      );
    }

    return resultPerson;
  } catch (error: any) {
    if (error instanceof AppError) {
      console.error(`[syncPdPerson] ${error.name}: ${error.message}`);
    } else {
      console.error(`[syncPdPerson] Unexpected error occurred:`, error);
    }
    throw error;
  }
};

// Execute if run directly
if (require.main === module) {
  (async () => {
    try {
      const pipedrivePerson = await syncPdPerson();
      console.log("=== Pipedrive Person Synced Successfully ===");
      console.log(JSON.stringify(pipedrivePerson, null, 2));
    } catch (error) {
      console.error("Execution failed:", error);
      process.exitCode = 1;
    }
  })();
}
