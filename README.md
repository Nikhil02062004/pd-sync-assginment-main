# Pipedrive Data Synchronization

A robust TypeScript solution for synchronizing contact data from local JSON payloads to Pipedrive CRM using dynamic field mappings.

---

## 🚀 Getting Started

### 1. Prerequisites
- Node.js (v18 or higher recommended)
- npm or pnpm

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Configuration
Create a `.env` file in the root directory (or copy from `.env.example`):
```bash
cp .env.example .env
```

Add your Pipedrive credentials:
```env
PIPEDRIVE_API_KEY=your_pipedrive_api_token_here
PIPEDRIVE_COMPANY_DOMAIN=your_company_domain_here
```

> **Note**: `PIPEDRIVE_COMPANY_DOMAIN` is optional. If omitted, the client defaults to `https://api.pipedrive.com/v1`.

### 4. Run the Synchronization
```bash
npm run build
npm start
# Or directly via ts-node:
npm run dev
```

### 5. Run the Test Suite
```bash
npm test
```

---

## 🏗️ Architecture & Project Structure

```
src/
├── types/
│   ├── pipedrive.ts          # Pipedrive Person, Owner, Organization, Contact Info types
│   ├── mapping.ts            # FieldMapping, InputData, PipedrivePersonPayload interfaces
│   └── api.ts                # API Response envelopes, Search structures, Client config
├── utils/
│   ├── errors.ts             # Custom typed error classes (ValidationError, MappingError, PipedriveApiError)
│   └── mapper.ts             # Dot-notation path resolution, alias fallbacks, contact normalizers
├── services/
│   └── pipedriveClient.ts    # REST API client with retry logic for 429 rate limits and 5xx errors
└── index.ts                  # Main syncPdPerson() implementation and execution entry point
tests/
├── mapper.test.ts            # Unit tests for field mapping and path resolution
├── pipedriveClient.test.ts   # Unit/Mock tests for Pipedrive API client & retries
└── syncPdPerson.test.ts      # End-to-end sync tests (create vs update flows)
```

---

## 🔍 Synchronization Flow

```
Start
  │
  ▼
1. Validate environment variables (PIPEDRIVE_API_KEY)
  │
  ▼
2. Build Pipedrive Person payload from inputData.json via mappings.json
  │
  ▼
3. Identify person name from mapped fields
  │
  ▼
4. Check if Person exists in Pipedrive (GET /v1/persons/search?term={name}&exact_match=true)
  │
  ├─► YES (Found) ──► Update existing Person (PUT /v1/persons/{id})
  │
  └─► NO (Not found) ──► Create new Person (POST /v1/persons)
  │
  ▼
5. Log & Return PipedrivePerson object
  │
  ▼
End
```

---

## 🛡️ Edge Cases Identified & Handled

1. **Nested Path Discrepancies & Aliases (`phone.home` vs `phoneNumber.home`)**:
   - `mappings.json` specifies `"inputKey": "phone.home"` while `inputData.json` has `"phoneNumber": { "home": "..." }`.
   - `getNestedValue` safely traverses dot-notated paths and includes alias fallbacks (`phone` ↔ `phoneNumber`, `email` ↔ `emailAdress` / `emailAddress`) before returning `undefined`.

2. **Contact Fields Format Compliance**:
   - Pipedrive requires `phone` and `email` as arrays of `{ value: string, label: string, primary: boolean }`.
   - `formatContactField` normalizes plain strings, string arrays, or labeled objects into compliant contact structures with proper labels (e.g. `home`, `work`, `mobile`).

3. **Search Matching & Disambiguation**:
   - Handles exact case-insensitive matches against `/v1/persons/search`.
   - When multiple persons share the same name, secondary attributes (email/phone) are used to disambiguate the correct record with informative logging.

4. **API Rate Limiting (HTTP 429) & Network Resilience**:
   - Pipedrive API enforces Token-Based Rate Limits (HTTP 429).
   - `PipedriveClient` implements automatic retries with jittered exponential backoff and inspects the `Retry-After` response header.

5. **Dynamic & Missing Name Mappings**:
   - Resolves composite names from separate `first_name` and `last_name` mappings if `name` is not explicitly mapped, with clear pre-flight validation errors if no name can be found.
