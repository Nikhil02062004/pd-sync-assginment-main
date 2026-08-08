import dotenv from "dotenv";
import type { FieldMapping, InputData } from "./types/mapping";
import type { PipedrivePerson } from "./types/pipedrive";
import defaultInputData from "./mappings/inputData.json";
import defaultMappings from "./mappings/mappings.json";
import { PipedriveClient } from "./services/pipedriveClient";
import { AppError, ValidationError } from "./utils/errors";
import { buildPipedrivePersonPayload, findMappedName } from "./utils/mapper";

dotenv.config();

/**
 * Sync person data from input JSON to Pipedrive using the mapping configuration.
 *
 * 1. Validates API credentials and input data.
 * 2. Maps input fields to Pipedrive person payload.
 * 3. Searches Pipedrive to check if person exists by name.
 * 4. Updates existing person or creates a new one.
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

    console.log("[syncPdPerson] Starting sync process...");

    if (!apiKey || !apiKey.trim()) {
      throw new ValidationError(
        "PIPEDRIVE_API_KEY is not defined. Please add PIPEDRIVE_API_KEY to your .env file."
      );
    }

    // Build person payload from mappings
    const payload = buildPipedrivePersonPayload(rawInput, mappingsList);

    // Resolve name to search and identify person
    const personName = payload.name || findMappedName(rawInput, mappingsList);
    if (!personName) {
      throw new ValidationError(
        "Unable to determine person name from input data. Ensure a field is mapped to 'name'.",
        "name"
      );
    }

    payload.name = personName;

    const client = new PipedriveClient({
      apiKey,
      companyDomain,
    });

    // Extract secondary fields for disambiguation if multiple matches are found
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

    console.log(`[syncPdPerson] Searching for existing person: "${personName}"...`);
    const existingPerson = await client.searchPersonByName(personName, {
      email: secondaryEmail,
      phone: secondaryPhone,
    });

    let resultPerson: PipedrivePerson;

    if (existingPerson) {
      console.log(
        `[syncPdPerson] Found existing person (ID: ${existingPerson.id}, Name: "${existingPerson.name}"). Updating...`
      );
      resultPerson = await client.updatePerson(existingPerson.id, payload);
      console.log(
        `[syncPdPerson] Successfully updated person (ID: ${resultPerson.id}).`
      );
    } else {
      console.log(
        `[syncPdPerson] No existing person found with name "${personName}". Creating new person...`
      );
      resultPerson = await client.createPerson(payload);
      console.log(
        `[syncPdPerson] Successfully created person (ID: ${resultPerson.id}).`
      );
    }

    return resultPerson;
  } catch (error: any) {
    if (error instanceof AppError) {
      console.error(`[syncPdPerson] ${error.name}: ${error.message}`);
    } else {
      console.error(`[syncPdPerson] Error during sync:`, error);
    }
    throw error;
  }
};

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
