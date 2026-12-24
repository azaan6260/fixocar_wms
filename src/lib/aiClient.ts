import { getSupabaseClient } from './supabaseClient';
import { getApiUrl } from './mobileBridge';

export type WorkshopAIAction =
  | 'scan-plate'
  | 'ai-diagnosis'
  | 'analyze-vehicle-image'
  | 'parse-job-card-pdf'
  | 'ai-chat'
  | 'ai-cost-estimate'
  | 'ai-priority-suggestion';

const LEGACY_PATHS: Record<WorkshopAIAction, string> = {
  'scan-plate': '/api/scan-plate',
  'ai-diagnosis': '/api/ai-diagnosis',
  'analyze-vehicle-image': '/api/ai-agent/analyze-vehicle-image',
  'parse-job-card-pdf': '/api/ai-agent/parse-job-card-pdf',
  'ai-chat': '/api/ai-agent/chat',
  'ai-cost-estimate': '/api/ai-cost-estimate',
  'ai-priority-suggestion': '/api/ai-priority-suggestion',
};

/**
 * Invokes the deployed Supabase Edge Function `ai-workshop` across Vercel, Android/iOS APKs,
 * and localhost with zero Express server dependency. Falls back to the legacy `/api/*` endpoint
 * only when Supabase is not configured.
 */
export async function invokeWorkshopAI<T = any>(
  action: WorkshopAIAction,
  payload: Record<string, any>
): Promise<T> {
  const client = getSupabaseClient();
  if (client) {
    const { data, error } = await client.functions.invoke('ai-workshop', {
      body: { action, ...payload },
    });

    if (!error && data) {
      return data as T;
    }

    let extractedMessage = error?.message || 'AI request failed.';
    if (error && (error as any).context) {
      try {
        const ctxJson = await (error as any).context.json();
        if (ctxJson?.error) extractedMessage = ctxJson.error;
      } catch {
        // Keep original error message
      }
    }

    return { success: false, error: extractedMessage } as T;
  }

  // Legacy Express fallback when running offline/without Supabase
  const res = await fetch(getApiUrl(LEGACY_PATHS[action]), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return {
      success: false,
      error: data?.error || `Request failed (${res.status})`,
    } as T;
  }
  return (data || { success: false, error: 'Empty server response' }) as T;
}
