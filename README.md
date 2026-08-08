# Pipedrive Data Synchronization

Assignment implementation for syncing contact/person records to Pipedrive CRM from a local JSON payload based on dynamic field mappings.

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Environment Variables
Create a `.env` file in the project root:
```env
PIPEDRIVE_API_KEY=your_pipedrive_api_token
PIPEDRIVE_COMPANY_DOMAIN=your_company_domain # optional
```
A `.env.example` file is provided as reference.

### 3. Run Sync
```bash
npm start
# or during development:
npm run dev
```

### 4. Run Tests
```bash
npm test
```

## How It Works

The main function `syncPdPerson()` (`src/index.ts`):
1. Reads input records (`src/mappings/inputData.json`) and mapping definitions (`src/mappings/mappings.json`).
2. Extracts and transforms values into Pipedrive's Person format (handles contact arrays, address strings, nested keys, and aliases).
3. Searches Pipedrive for an existing Person with the mapped name via `GET /v1/persons/search`.
4. If found: updates the existing record via `PUT /v1/persons/:id`.
5. If not found: creates a new record via `POST /v1/persons`.
6. Returns the updated/created `PipedrivePerson` object.

## Edge Cases Handled

1. **Path mismatch and aliases in input data**:
   - The mapping may define `phone.home`, but the payload might store it under `phoneNumber.home` or use `emailAdress` vs `email`.
   - The mapper helper checks direct dot-notated paths and falls back to common key aliases without throwing `undefined` reference errors.

2. **Pipedrive contact field structures**:
   - Pipedrive requires `phone` and `email` as array of objects: `[{ value, label, primary }]`.
   - The formatter handles raw strings, string arrays, or labeled objects and normalizes them into Pipedrive's required array schema.

3. **Multiple search matches**:
   - If `/persons/search` returns multiple exact name matches, the client compares secondary identifiers (email / phone) to match the right record.

4. **Rate limiting (429) and network retries**:
   - API calls automatically retry on HTTP 429 status (reading `Retry-After` header) and transient 5xx errors with exponential backoff and jitter.

5. **Split name mappings**:
   - Handles payloads where first and last names are mapped separately (`first_name` and `last_name`) by combining them into a full name for identification.

## Project Structure

- `src/index.ts` - Main sync orchestrator (`syncPdPerson`)
- `src/services/pipedriveClient.ts` - Pipedrive REST API client with retry logic
- `src/utils/mapper.ts` - Data transformation, dot-notation resolver, and field normalizers
- `src/utils/errors.ts` - Domain error classes
- `src/types/` - TypeScript type definitions
- `tests/` - Unit and integration test suite
