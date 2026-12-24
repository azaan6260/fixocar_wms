import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parseDataUrl(dataUrl: string, fallbackMime = "image/jpeg"): { mimeType: string; data: string } {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: fallbackMime, data: String(dataUrl || "").trim() };
}

function extractJson(text: string): any {
  const trimmed = String(text || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

async function callGeminiJson(parts: any[], temperature = 0.2): Promise<any> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in Supabase Edge Function Secrets.");
  }

  const model = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature,
        responseMimeType: "application/json",
      },
    }),
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = payload?.error?.message || `Gemini API returned HTTP ${res.status}`;
    throw new Error(msg);
  }

  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (!rawText) {
    throw new Error("Empty response received from Gemini AI.");
  }
  return extractJson(rawText);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return jsonResponse({ success: false, error: "Authentication required" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData?.user) {
      return jsonResponse({ success: false, error: "Invalid or expired session" }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (!Deno.env.get("GEMINI_API_KEY")) {
      return jsonResponse(
        {
          success: false,
          error: "AI service not configured yet. Add GEMINI_API_KEY in Supabase Dashboard → Edge Functions → Secrets.",
        },
        503
      );
    }

    if (action === "scan-plate") {
      const { mimeType, data } = parseDataUrl(body.imageBase64, "image/jpeg");
      const result = await callGeminiJson([
        {
          text:
            "Read the Indian vehicle license plate from this image. Return strict JSON: " +
            '{"plateNumber":"MH12AB1234 or UNKNOWN","vehicleType":"Hatchback|Sedan|SUV|Truck|Two-Wheeler|Unknown","vehicleColor":"White|Silver|Grey|Black|Red|Blue|Unknown","confidence":"high|medium|low"}. ' +
            "Strip spaces and hyphens from plateNumber.",
        },
        { inline_data: { mime_type: mimeType, data } },
      ]);
      return jsonResponse({
        success: true,
        plateNumber: String(result?.plateNumber || "UNKNOWN").toUpperCase().replace(/[^A-Z0-9]/g, ""),
        vehicleType: result?.vehicleType || "Unknown",
        vehicleColor: result?.vehicleColor || "Unknown",
        confidence: result?.confidence || "medium",
      });
    }

    if (action === "ai-diagnosis") {
      const vehicleInfo = body.vehicleInfo || {};
      const symptoms = String(body.reportedSymptoms || "");
      const diagnosis = await callGeminiJson([
        {
          text:
            `You are an expert Indian car workshop diagnostic advisor.\n` +
            `Vehicle: ${vehicleInfo.year || ""} ${vehicleInfo.make || ""} ${vehicleInfo.model || ""} (${vehicleInfo.mileage || 0} km).\n` +
            `Reported symptoms: ${symptoms}\n` +
            `Return strict JSON with Indian Rupee (INR) GST-inclusive estimates:\n` +
            `{"summary":"brief root cause","suggestedTasks":[{"title":"Task name","category":"MECHANICAL|ELECTRICAL|AC|BRAKE|SUSPENSION|PAINT|DENTING|WASHING|OTHER","team":"Mechanical|Electrical|Paint|Denting|Detailing & Washing","estimatedCost":500,"customerPrice":1500,"requiresCustomerApproval":false}]}`,
        },
      ]);
      return jsonResponse({ success: true, diagnosis });
    }

    if (action === "analyze-vehicle-image") {
      const { mimeType, data } = parseDataUrl(body.imageBase64, "image/jpeg");
      const modelsHint = Array.isArray(body.carModels)
        ? body.carModels.slice(0, 40).map((m: any) => `${m.make} ${m.model}`).join(", ")
        : "";
      const analysis = await callGeminiJson([
        {
          text:
            `Analyze this vehicle photo for an Indian workshop check-in. Known models include: ${modelsHint}.\n` +
            `Return strict JSON: {"plateNumber":"MH12AB1234 or DETECTED","make":"...","model":"...","variant":"","color":"...","fuelType":"Petrol|Diesel|CNG|Electric|Hybrid","visibleDamage":["..."],"suggestedTasks":["..."]}`,
        },
        { inline_data: { mime_type: mimeType, data } },
      ]);
      return jsonResponse({ success: true, analysis });
    }

    if (action === "parse-job-card-pdf") {
      const fileName = String(body.fileName || "job-card.pdf");
      const extractedText = String(body.extractedText || "").slice(0, 12000);
      const stdJobsHint = Array.isArray(body.standardJobs)
        ? body.standardJobs.slice(0, 50).map((j: any) => `${j.title} (${j.category}, ₹${j.retailPrice || j.defaultPrice || 0})`).join("; ")
        : "";
      const parts: any[] = [
        {
          text:
            `Parse this automotive work order / job card document (${fileName}) into structured JSON.\n` +
            `Reference standard jobs: ${stdJobsHint}\n` +
            (extractedText ? `Extracted text:\n${extractedText}\n` : "") +
            `Return strict JSON: {"registrationNumber":"...","make":"...","model":"...","variant":"","color":"Standard","fuelType":"Petrol","isCars24":false,"cars24RefNo":"","tasks":[{"title":"...","category":"PAINT|DENTING|MECHANICAL|ELECTRICAL|AC|WASHING|OTHER","customerPrice":0,"estimatedCost":0}],"requiredParts":[{"name":"...","quantity":1}]}`,
        },
      ];
      if (!extractedText && body.fileBase64) {
        const parsedFile = parseDataUrl(body.fileBase64, "application/pdf");
        parts.push({ inline_data: { mime_type: parsedFile.mimeType, data: parsedFile.data } });
      }
      const parsedJobCard = await callGeminiJson(parts);
      return jsonResponse({ success: true, parsedJobCard });
    }

    if (action === "ai-chat") {
      const reply = await callGeminiJson([
        {
          text:
            `You are FixoCar AI Workshop Co-Pilot for Indian automotive workshops.\n` +
            `User role: ${body.userRole || "STAFF"}, Name: ${body.userName || "Staff"}.\n` +
            `Live workshop snapshot: ${JSON.stringify(body.workshopSnapshot || {}).slice(0, 8000)}\n` +
            `Learned rules: ${JSON.stringify(body.learnedRules || []).slice(0, 2000)}\n` +
            `User message: ${String(body.message || "")}\n` +
            `Return strict JSON: {"message":"clear concise answer in markdown","followUpPrompts":["...","..."],"extractedNewRule":null}\n` +
            `If the user teaches a new rule (e.g. "teach: ..." or "remember: ..."), populate extractedNewRule as {"triggerKeyword":"...","instruction":"...","defaultParts":[],"videoCheckPrompt":""}.`,
        },
      ]);
      return jsonResponse({ success: true, reply });
    }

    if (action === "ai-cost-estimate") {
      const estimate = await callGeminiJson([
        {
          text:
            `Create an itemized GST-inclusive INR repair estimate for an Indian workshop.\n` +
            `Input: ${JSON.stringify(body).slice(0, 8000)}\n` +
            `Return strict JSON: {"summary":"...","totalEstimatedCost":0,"totalCustomerPrice":0,"estimatedHours":2,"itemizedBreakdown":[{"id":"est-1","title":"...","category":"MECHANICAL|PAINT|DENTING|ELECTRICAL|AC|WASHING|OTHER","partCost":0,"labourCost":0,"estimatedCost":0,"customerPrice":0,"notes":""}]}`,
        },
      ]);
      return jsonResponse({ success: true, estimate });
    }

    if (action === "ai-priority-suggestion") {
      const analysis = await callGeminiJson([
        {
          text:
            `Analyze this active workshop job card and suggest priority & next actions.\n` +
            `Job context: ${JSON.stringify(body.jobContext || {}).slice(0, 6000)}\n` +
            `Return strict JSON: {"priorityLevel":"CRITICAL|HIGH|MEDIUM|LOW","priorityScore":75,"headline":"...","reasoning":"...","recommendedActions":["..."],"estimatedRisk":""}`,
        },
      ]);
      return jsonResponse({ success: true, analysis });
    }

    return jsonResponse({ success: false, error: `Unknown AI action: ${action}` }, 400);
  } catch (err: any) {
    console.error("[AI_WORKSHOP_EDGE]", err);
    return jsonResponse({ success: false, error: err?.message || "AI request failed" }, 500);
  }
});
