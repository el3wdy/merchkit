---
name: vodafone-smsconnect
description: Use when sending or receiving SMS via Vodafone Qatar Global Connect / SMSConnect, calling connectsms.vodafone.com.qa, implementing HTTP GET or SOAP sendMessage, MO inbound callbacks, DLR/DSR delivery reports, GSM 03.38 vs UCS-2 limits, sender mask/short code, or debugging 400/401/405/500 SMS gateway errors.
---

# Vodafone SMSConnect Gateway API (v1.0)

Vendor: Vodafone Global Connect (Qatar). Transport: **HTTP GET** or **SOAP**. One recipient per SMS.

**Prefer HTTP GET** unless the task explicitly requires SOAP.

## Agent rules

- Do not invent parameters. Use only fields in this skill.
- Credentials (`application`, `password`) are supplied by Vodafone. Never hardcode them. Never commit them.
- `destination` is international MSISDN digits only: no `+`, spaces, or dashes. Example: `+974 707 25 707` → `97470725707`.
- Submit `content` as **UTF-8**. The gateway converts GSM 03.38 vs UCS-2. Do not pre-encode UCS-2.
- **URL-encode every query value** on HTTP GET (especially `content`, `password`, `mask`).
- Do not open SendServlet in a browser. It is a web-service endpoint, not a page.
- Store the returned **message ID**. DLRs key off that ID.
- MO and DLR callback URLs must have **no query string**. Vodafone appends `?…`.
- `mask` is optional, max 11 GSM 03.38 characters, **case-sensitive**, and must already be configured on the SMSConnect application.
- HTTP `source` / SOAP `requestSource` is the customer **short code**, not a free-form from-name.

## Endpoints

| Protocol | Purpose | URL |
|---|---|---|
| HTTP GET | Send MT SMS | `https://connectsms.vodafone.com.qa/SMSConnect/SendServlet` |
| SOAP | WSDL | `https://connectsms.vodafone.com.qa/SMSConnect/services/SendSOAP?wsdl` |
| SOAP | Operation | `sendMessage` |
| SOAP spec | External | http://www.w3.org/TR/2000/NOTE-SOAP-20000508/ |
| WSDL spec | External | http://www.w3.org/TR/2001/NOTE-wsdl-20010315 |

Vendor note: the service is also reachable over `http` (non-TLS). Prefer HTTPS.

## Protocol choice

```
Need SOAP WSDL / sendMessageResponse object? → SOAP
Otherwise → HTTP GET
```

HTTP and SOAP share most fields but **not the same names**:

| Concept | HTTP GET | SOAP |
|---|---|---|
| Originating short code | `source` * | `requestSource` * |
| Extra SOAP-only | — | `cost`, `replyTo`, `smsClass` |

## Character set and billing

Gateway converts automatically. Billable segments depend on the resulting encoding.

| Encoding | When | Single SMS | Concatenated (per segment) |
|---|---|---|---|
| GSM 03.38 | All chars in default alphabet | 160 | 153 |
| UCS-2 | Any non-GSM char (Arabic, Chinese, etc.) | 70 | 67 |

- A few GSM 03.38 **extended** characters count as **2** characters.
- Concatenated messages are billed by **segment count**, not by one logical message.
- Refs: http://en.wikipedia.org/wiki/GSM_03.38 · http://en.wikipedia.org/wiki/Concatenated_SMS

## Send MT SMS — HTTP GET

Method: `GET` only (`405` if another method is used).

### Parameters

`*` = mandatory.

| Param | Type | Required | Notes |
|---|---|---|---|
| `application` | string | * | Username supplied by Vodafone |
| `password` | string | * | Password supplied by Vodafone |
| `destination` | string | * | International MSISDN digits, e.g. `97470725707` |
| `content` | string | * | Message body, UTF-8 |
| `source` | string | * | Provisioned short code |
| `reference` | string | no | Free-form, max **255** chars; useful for reporting |
| `customer` | string | no | Vendor field; do not invent a meaning |
| `class` | string | no | Message type |
| `mask` | string | no | Display-from override; max 11 GSM 03.38 chars; pre-configured; case-sensitive |

### Request shape

```
https://connectsms.vodafone.com.qa/SMSConnect/SendServlet?application=<username>&password=<password>&content=<message_text>&destination=<msisdn_with_country_code>&source=<shortcode>&mask=<mask>
```

Replace placeholders with real values. Omit unused optional params rather than sending empty ones.

### Responses

| Result | HTTP | Body |
|---|---|---|
| Success | `200 OK` | Message ID (plain). Persist it for DLR matching. |
| Failure (doc) | `500` | Textual reason the SMS was not sent |
| Invalid / limit | `400` | Invalid request format **or** SMS limit exceeded (detail in body) |
| Auth | `401` | Unauthorized |
| Wrong method | `405` | Method not allowed for this resource |

Treat any non-200 as failure. Do not assume the message was queued.

### Example (Node)

```javascript
const params = new URLSearchParams({
  application: process.env.VODAFONE_SMS_APPLICATION,
  password: process.env.VODAFONE_SMS_PASSWORD,
  destination: "97470725707",
  content: "Your verification code is 123456",
  source: process.env.VODAFONE_SMS_SHORTCODE,
});

const url = `https://connectsms.vodafone.com.qa/SMSConnect/SendServlet?${params}`;
const res = await fetch(url, { method: "GET" });
const body = await res.text();

if (!res.ok) {
  throw new Error(`SMSConnect ${res.status}: ${body}`);
}

const messageId = body.trim();
```

## Send MT SMS — SOAP

Operation: `sendMessage` (WSDL). Auth: valid `application` + `password`.

### Parameters

`*` = mandatory.

| Param | Type | Required | Notes |
|---|---|---|---|
| `application` | string | * | Supplied by Vodafone |
| `password` | string | * | Supplied by Vodafone |
| `destination` | string | * | International MSISDN digits |
| `content` | string | * | UTF-8 body |
| `requestSource` | string | * | Provisioned short code |
| `reference` | string | no | Free-form |
| `customer` | string | no | Vendor field |
| `class` | string | no | Message type |
| `mask` | string | no | Same mask rules as HTTP |
| `cost` | string | no | SOAP-only |
| `replyTo` | string | no | SOAP-only |
| `smsClass` | int | no | SOAP-only |

### Responses

**Success:** `sendMessageResponse` containing a `MessageStatus` object:

- recipient mobile number
- queued status
- `messageid` assigned by SMSConnect

If `status` is **not** `queued`, the send failed. Reason is in `description`.

**Failure:** SOAP fault with an error description.

Currently **only one recipient per SMS**.

## Receive MO SMS (inbound)

Handset → Vodafone → **HTTP GET** to the merchant **MO Callback URL**.

Register the MO URL in the SMSConnect gateway. The URL must not include a query string.

### Callback query params

| Param | Meaning |
|---|---|
| `id` | Gateway message ID |
| `source` | Sender MSISDN |
| `destination` | Destination short code |
| `content` | Message body |

### Example

```
http://yourserver.com/receiveMessage?id=1234567890&source=97470725707&destination=92627&content=160+character+sms+message+content+here
```

Respond quickly with HTTP 2xx. Do not block on downstream work.

## Receive DLR / DSR (delivery status)

Carriers emit delivery reports for MT messages. Vodafone forwards them as **HTTP GET** to the **Status Callback URL** (vendor also calls this DSR URL).

Register the DLR/DSR URL in the SMSConnect gateway.

### Callback query params

| Param | Meaning |
|---|---|
| `id` | Same gateway message ID returned on send |
| `status` | Status text |

### Example

```
http://yourserver.com/receiveStatus?id=54321&status=received
```

### Statuses to handle

Exact strings vary by carrier. Handle at least:

| Status | Meaning |
|---|---|
| `QUEUED` | Queued on the Vodafone gateway |
| `ACCEPTED` | Accepted by the SMSC |
| `RECEIVED` | Received by the handset |
| `REJECTED` | Carrier rejected the message |
| `EXPIRED` | SMSC could not deliver within expiry |
| `UNDELIVERED` | Not delivered to the handset |
| `DEAD` | Deleted at the SMSC |
| `UNKNOWN` | Unknown status |

Match on `id`. Compare status case-insensitively (`received` in the example vs `RECEIVED` in the table).

## Common mistakes

| Mistake | Fix |
|---|---|
| `+974…` or spaced MSISDN | Digits only: `97470725707` |
| Unencoded `content` | `URLSearchParams` / equivalent |
| SOAP `requestSource` on HTTP | HTTP uses `source` |
| HTTP `source` on SOAP | SOAP uses `requestSource` |
| Browsing SendServlet | Server-side GET only |
| Assuming 1 SMS = 1 charge | Concatenated / UCS-2 = multiple segments |
| Arabic/emoji without checking length | UCS-2: 70 / 67 per segment |
| Inventing a from-name via `mask` | Mask must be pre-provisioned |
| Callback URL with `?foo=bar` | Bare path; gateway appends query |
| Discarding send body | Persist message ID for DLRs |
| POST/PUT to SendServlet | GET only → `405` |
| Treating `status != queued` SOAP as success | Failed; read `description` |

## Implementation checklist

1. Credentials + short code from Vodafone; store in env/secrets.
2. If using mask: confirm it is configured on the SMSConnect app.
3. Send via HTTP GET (or SOAP `sendMessage`); URL-encode; UTF-8 content.
4. On HTTP 200 / SOAP `queued`, persist `messageid`.
5. Register MO URL and DLR/DSR URL in SMSConnect (no query string).
6. Implement GET handlers for MO (`id,source,destination,content`) and DLR (`id,status`).
7. Map DLR statuses in the table above; do not assume a closed set beyond those names.
