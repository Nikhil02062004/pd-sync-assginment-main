import type { PipedriveContactInfo } from "./pipedrive";

/**
 * Represents a mapping rule between a Pipedrive Person field and an input data field.
 */
export interface FieldMapping {
  /** The key/property name in the Pipedrive Person payload (e.g. 'name', 'email', 'phone') */
  pipedriveKey: string;
  /** The key or dot-notated path in the input data (e.g. 'fullName', 'emailAdress', 'phone.home') */
  inputKey: string;
}

/**
 * Arbitrary structured input data representing a person.
 */
export interface InputData {
  [key: string]: any;
}

/**
 * Payload used to create or update a Pipedrive Person.
 */
export interface PipedrivePersonPayload {
  name?: string;
  first_name?: string;
  last_name?: string;
  email?: PipedriveContactInfo[] | string;
  phone?: PipedriveContactInfo[] | string;
  org_id?: number;
  owner_id?: number;
  postal_address?: string;
  job_title?: string;
  notes?: string;
  visible_to?: string;
  [key: string]: any;
}
