export const HARBOR_OPENAPI = `openapi: 3.0.3
info:
  title: Harbor Ledger
  version: "1.4.0"
  description: Off-chain invoices that settle to a public chain address.
servers:
  - url: https://api.harbor.example
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
  schemas:
    Invoice:
      type: object
      required: [id, amount, currency, settlementAddress, status]
      properties:
        id:
          type: string
          format: uuid
        amount:
          type: integer
        currency:
          type: string
          enum: [USD, EUR]
        settlementAddress:
          type: string
          description: Public chain address that receives settlement.
          example: "0x0000000000000000000000000000000000000000"
        status:
          type: string
          enum: [open, settled, void]
        payerEmail:
          type: string
          format: email
    InvoiceDraft:
      type: object
      required: [amount, currency, settlementAddress]
      properties:
        amount:
          type: integer
        currency:
          type: string
          enum: [USD, EUR]
        settlementAddress:
          type: string
        memo:
          type: string
    Error:
      type: object
      required: [title, status]
      properties:
        title:
          type: string
        status:
          type: integer
        detail:
          type: string
security:
  - bearerAuth: []
paths:
  /health:
    get:
      operationId: getHealth
      summary: Liveness
      security: []
      responses:
        "200":
          description: Service is up
          content:
            application/json:
              schema:
                type: object
                required: [ok]
                properties:
                  ok:
                    type: boolean
  /invoices:
    get:
      operationId: listInvoices
      summary: List invoices
      parameters:
        - name: status
          in: query
          required: false
          schema:
            type: string
            enum: [open, settled, void]
      responses:
        "200":
          description: A page of invoices
          content:
            application/json:
              schema:
                type: object
                required: [invoices]
                properties:
                  invoices:
                    type: array
                    items:
                      $ref: "#/components/schemas/Invoice"
        "401":
          description: Unauthorized
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Error"
    post:
      operationId: createInvoice
      summary: Create an invoice
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: "#/components/schemas/InvoiceDraft"
      responses:
        "201":
          description: Created
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Invoice"
        "400":
          description: Invalid invoice
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Error"
  /invoices/{invoiceId}:
    get:
      operationId: getInvoice
      summary: Read one invoice
      parameters:
        - name: invoiceId
          in: path
          required: true
          schema:
            type: string
            format: uuid
      responses:
        "200":
          description: The invoice
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Invoice"
        "404":
          description: Missing invoice
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Error"
`;

export const HARBOR_FAULTY = `openapi: 3.0.3
info:
  title: Harbor Ledger Draft
  version: "0.2.0"
servers:
  - url: http://127.0.0.1:8080
paths:
  /invoices:
    get:
      operationId: listInvoices
      summary: List invoices
      security: []
      parameters:
        - name: api_key
          in: query
          required: false
          schema:
            type: string
            example: hunter2
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema:
                type: object
                properties:
                  token:
                    type: string
                    example: hunter2
  /invoices/{invoiceId}:
    get:
      operationId: getInvoice
      summary: Read one invoice
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema:
                type: object
                properties:
                  id:
                    type: string
`;

export const ZOD_SAMPLE = `import { z } from "zod";

export const Invoice = z.object({
  id: z.string().uuid(),
  amount: z.number().int(),
  currency: z.enum(["USD", "EUR"]),
  settlementAddress: z.string(),
  payerEmail: z.string().email().optional(),
});
`;

export const JSON_SCHEMA_SAMPLE = `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Settlement",
  "type": "object",
  "required": ["address", "chainId", "amount"],
  "properties": {
    "address": { "type": "string" },
    "chainId": { "type": "integer" },
    "amount": { "type": "string", "description": "Decimal amount." },
    "memo": { "type": "string" }
  }
}
`;
