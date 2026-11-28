"use strict";

class ProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

function requireMessage(value) {
  const message = typeof value === "string" ? value.trim() : "";
  if (!message) throw new ProviderError("message is required", 400);
  if (message.length > 2000) throw new ProviderError("message must be 2000 characters or fewer", 400);
  return message;
}

function requireNumbers(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new ProviderError("at least one recipient number is required", 400);
  }
  return values;
}

function normalizeSmsNumbers(values) {
  const numbers = requireNumbers(values).map((value) => {
    const digits = String(value).replace(/\D/g, "");
    const national = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
    if (!/^[6-9]\d{9}$/.test(national)) {
      throw new ProviderError("all SMS recipients must be valid Indian mobile numbers", 400);
    }
    return national;
  });
  return [...new Set(numbers)];
}

function normalizeCallNumber(value) {
  const input = String(value || "").trim();
  const digits = input.replace(/\D/g, "");
  let e164;
  if (input.startsWith("+")) {
    e164 = "+" + digits;
  } else if (/^[6-9]\d{9}$/.test(digits)) {
    e164 = "+91" + digits;
  } else {
    e164 = "+" + digits;
  }
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) {
    throw new ProviderError("call recipients must be valid international phone numbers", 400);
  }
  return e164;
}

function requireApiKey(key) {
  if (!key) throw new ProviderError("provider API key is not configured", 503);
}

function providerBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(0, 1000);
  }
}

async function sendSms({ apiKey, numbers, message, fetchImpl = fetch }) {
  requireApiKey(apiKey);
  const recipients = normalizeSmsNumbers(numbers);
  const sms = requireMessage(message);
  const response = await fetchImpl("https://www.fast2sms.com/dev/bulkV2", {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: apiKey },
    body: JSON.stringify({
      route: "q",
      language: "english",
      message: sms,
      numbers: recipients.join(","),
      flash: 0
    })
  });
  const text = await response.text();
  const result = providerBody(text);
  const providerRejected = result && typeof result === "object" &&
    (result.return === false || result.success === false);
  return { ok: response.ok && !providerRejected, http: response.status, resp: result };
}

async function sendOmniCalls({ apiKey, agentId, numbers, message, fetchImpl = fetch }) {
  requireApiKey(apiKey);
  const recipients = requireNumbers(numbers).map(normalizeCallNumber);
  const agent = Number(agentId || "288218");
  if (!Number.isSafeInteger(agent) || agent <= 0) {
    throw new ProviderError("agentId must be a positive integer", 400);
  }
  const note = typeof message === "string" ? message.trim().slice(0, 2000) : "";
  const results = [];
  for (const to of [...new Set(recipients)]) {
    const response = await fetchImpl("https://omnidim.io/api/v1/calls/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
      body: JSON.stringify({
        agent_id: agent,
        to_number: to,
        call_context: { source: "TNSDMA-dashboard", note },
        metadata: { source: "TNSDMA-dashboard", note }
      })
    });
    results.push({
      to,
      http: response.status,
      resp: (await response.text()).slice(0, 1000)
    });
  }
  return { ok: results.every((result) => result.http >= 200 && result.http < 300), agent, results };
}

module.exports = { ProviderError, sendSms, sendOmniCalls };
